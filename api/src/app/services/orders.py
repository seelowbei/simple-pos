import hashlib
import json
import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime
from uuid import uuid4

from app.db import items, order_status, orders, owners, promos
from app.db.database import ConstraintError, Database, Statement
from app.domain.item import Item
from app.domain.order import Order, OrderSummary, PaymentWarning
from app.domain.owner import Owner
from app.domain.pricing import (
    PROMO_PROBLEMS,
    Cart,
    CartQuote,
    PromoStatus,
    merge_lines,
    normalize_promo_code,
    quote_cart,
)
from app.domain.promo import PromoCode
from app.domain.shop_settings import ShopSettings
from app.domain.times import singapore_day_end, singapore_day_start, utc_text
from app.errors import AppError, ErrorCode
from app.services.daily_limits import count_today, refuse_over_limit

PAGE_SIZE = 50
DEMO_ORDERS_PER_DAY = 500
CURSOR = re.compile(r"([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z)_([0-9]{1,15})")


@dataclass(frozen=True, slots=True)
class QuotedCart:
    """A quote with the shop settings, items and code it was priced with."""

    cart: Cart
    quote: CartQuote
    shop: ShopSettings
    items: dict[str, Item]
    promo: PromoCode | None


@dataclass(frozen=True, slots=True)
class OrderPage:
    orders: list[OrderSummary]
    next_cursor: str | None
    payment_warnings: list[PaymentWarning]


async def quote(db: Database, owner_id: str, cart: Cart) -> QuotedCart:
    return await _quote(db, owner_id, _normalized(cart), datetime.now(UTC))


async def create(db: Database, owner: Owner, cart: Cart, idempotency_key: str) -> Order:
    """Create an order, or return the one already made with the same key and cart."""
    cart = _normalized(cart)
    request_hash = _hash(cart)
    if repeated := await _find_repeated(db, owner.id, idempotency_key, request_hash):
        return repeated

    now = datetime.now(UTC)
    quoted = await _quote(db, owner.id, cart, now)
    priced = quoted.quote.priced
    if priced is None:
        # A simultaneous request with this key may have just taken the code's last use.
        if repeated := await _find_repeated(db, owner.id, idempotency_key, request_hash):
            return repeated
        problem = quoted.quote.problems[0]
        raise AppError(ErrorCode(problem.code), problem.message)

    order_id = str(uuid4())
    writes: list[Statement] = []
    if quoted.promo:
        writes.append(promos.claim_use(owner_id=owner.id, promo_id=quoted.promo.id))
    writes += orders.insert(
        order_id=order_id,
        owner_id=owner.id,
        idempotency_key=idempotency_key,
        request_hash=request_hash,
        shop=quoted.shop,
        promo=quoted.promo,
        discount_percent=cart.discount_percent,
        cart=priced,
        lines=[
            orders.NewLine(
                id=str(uuid4()),
                line_no=line.line_no,
                item_id=line.item_id,
                name=quoted.items[line.item_id].name,
                unit_price_cents=line.unit_price_cents,
                qty=line.qty,
                net_cents=line.net_cents,
            )
            for line in priced.lines
        ],
        created_at=utc_text(now),
    )
    if owner.is_demo:
        # Last, so a repeated request fails on its key and not on the limit.
        writes.append(count_today("demo-orders", DEMO_ORDERS_PER_DAY))
    try:
        with refuse_over_limit("The demo shop has reached its limit of orders for today."):
            return await save(db, owner.id, order_id, writes)
    except ConstraintError as error:
        # Checked first, because a repeat can fail on the code's limit before it fails on its key.
        if repeated := await _find_repeated(db, owner.id, idempotency_key, request_hash):
            return repeated
        if promos.is_over_limit(error):
            raise _promo_refused("used_up") from error
        if orders.is_promo_missing(error):
            raise _promo_refused("inactive") from error
        raise


async def get(db: Database, owner_id: str, order_id: str) -> Order:
    return await save(db, owner_id, order_id, [])


async def save(db: Database, owner_id: str, order_id: str, writes: Sequence[Statement]) -> Order:
    """Send the writes and read the order back, all in one batch."""
    reads = orders.select(owner_id=owner_id, order_id=order_id)
    results = await db.batch([*writes, *reads])
    order = orders.to_order(results[len(writes) :])
    if order is None:
        raise AppError(ErrorCode.NOT_FOUND, "This order was not found.")
    return order


async def list_page(
    db: Database,
    owner_id: str,
    *,
    from_day: date | None,
    to_day: date | None,
    number: str | None,
    cursor: str | None,
) -> OrderPage:
    matching = orders.OrderFilter(
        created_from=singapore_day_start(from_day) if from_day else None,
        created_to=singapore_day_end(to_day) if to_day else None,
        number=number.upper() if number else None,
    )
    found_orders, warnings = await orders.list_page(
        db,
        owner_id=owner_id,
        matching=matching,
        before=_read_cursor(cursor) if cursor else None,
        limit=PAGE_SIZE + 1,
    )
    page = found_orders[:PAGE_SIZE]
    has_more = len(found_orders) > PAGE_SIZE
    return OrderPage(
        orders=page,
        next_cursor=f"{page[-1].created_at}_{page[-1].order_no}" if has_more else None,
        payment_warnings=warnings,
    )


async def cancel(db: Database, owner_id: str, order_id: str) -> Order:
    """Cancel an unpaid order and return its promo use. A repeat returns the cancelled order."""
    writes = order_status.cancel(owner_id=owner_id, order_id=order_id)
    order = await save(db, owner_id, order_id, writes)
    if order.status != "cancelled":
        raise not_unpaid(order)
    return order


def not_unpaid(order: Order) -> AppError:
    """Say why the guard in `db/order_status.py` refused to change this order."""
    if order.status == "pending":
        message = "A Stripe payment for this order is still open. Close it first."
        return AppError(ErrorCode.PAYMENT_LIVE, message)
    message = (
        "This order is already paid." if order.status == "paid" else "This order was cancelled."
    )
    return AppError(ErrorCode.ORDER_NOT_PENDING, message)


def _promo_refused(status: PromoStatus) -> AppError:
    code, message = PROMO_PROBLEMS[status]
    return AppError(ErrorCode(code), message)


async def _quote(db: Database, owner_id: str, cart: Cart, now: datetime) -> QuotedCart:
    item_ids = [line.item_id for line in cart.lines]
    reads = [
        owners.select_settings(owner_id),
        items.select_on_sale(owner_id=owner_id, item_ids=item_ids),
    ]
    if cart.promo_code:
        reads.append(promos.select_by_code(owner_id=owner_id, code=cart.promo_code))
    shop_result, items_result, *promo_results = await db.batch(reads)
    shop = owners.to_settings(shop_result.rows[0])
    on_sale = {row["id"]: items.to_item(row) for row in items_result.rows}
    promo_rows = [row for result in promo_results for row in result.rows]
    promo = promos.to_promo_code(promo_rows[0]) if promo_rows else None
    priced = quote_cart(
        cart.lines,
        {item.id: item.price_cents for item in on_sale.values()},
        discount_percent=cart.discount_percent,
        max_discount_percent=shop.max_discount_percent,
        promo_code=cart.promo_code,
        promo=promo.promo if promo else None,
        gst_rate_bp=shop.gst_rate_bp if shop.gst_registered else None,
        now=now,
    )
    return QuotedCart(cart=cart, quote=priced, shop=shop, items=on_sale, promo=promo)


async def _find_repeated(
    db: Database, owner_id: str, idempotency_key: str, request_hash: str
) -> Order | None:
    saved = await orders.find_by_key(db, owner_id=owner_id, idempotency_key=idempotency_key)
    if saved is None:
        return None
    if saved["request_hash"] != request_hash:
        message = "This sale was already sent with different details."
        raise AppError(ErrorCode.IDEMPOTENCY_CONFLICT, message)
    return await get(db, owner_id, saved["id"])


def _normalized(cart: Cart) -> Cart:
    return Cart(
        lines=merge_lines(cart.lines),
        discount_percent=cart.discount_percent,
        promo_code=normalize_promo_code(cart.promo_code) if cart.promo_code else None,
    )


def _hash(cart: Cart) -> str:
    lines = [[line.item_id, line.qty] for line in cart.lines]
    body = json.dumps([lines, cart.discount_percent, cart.promo_code])
    return hashlib.sha256(body.encode()).hexdigest()


def _read_cursor(cursor: str) -> tuple[str, int]:
    match = CURSOR.fullmatch(cursor)
    if match is None:
        raise AppError(ErrorCode.VALIDATION, "cursor: not a cursor from this list.")
    return match[1], int(match[2])
