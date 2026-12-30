from typing import Annotated

from fastapi import APIRouter, Query

from app.dependencies import CurrentOwner, CurrentSettings, Db, StripeClient
from app.domain.order import OrderSummary, format_invoice_no, format_order_no
from app.domain.pricing import Cart, CartLine
from app.errors import ErrorCode
from app.routers.order_out import order_out, warning_out
from app.routers.responses import SESSION_READ, SESSION_WRITE, errors
from app.schemas.common import IdempotencyKey, Totals
from app.schemas.orders import (
    CartIn,
    CartProblem,
    OrderFilters,
    OrderOut,
    OrderPage,
    QuoteOut,
    SaleLine,
)
from app.schemas.orders import OrderSummary as OrderSummaryOut
from app.services import orders, payments
from app.services.orders import QuotedCart

router = APIRouter(tags=["orders"])


def to_cart(body: CartIn) -> Cart:
    return Cart(
        lines=tuple(CartLine(line.item_id, line.qty) for line in body.lines),
        discount_percent=body.discount_percent,
        promo_code=body.promo_code,
    )


def quote_out(quoted: QuotedCart) -> QuoteOut:
    cart, quote, shop, priced = quoted.cart, quoted.quote, quoted.shop, quoted.quote.priced
    return QuoteOut(
        lines=[
            SaleLine(
                item_id=line.item_id,
                name=quoted.items[line.item_id].name,
                unit_price_cents=line.unit_price_cents,
                qty=line.qty,
                amount_cents=line.amount_cents,
            )
            for line in quote.lines
        ],
        totals=Totals(
            subtotal_cents=priced.subtotal_cents,
            discount_percent=cart.discount_percent,
            discount_cents=priced.discount_cents,
            promo_code=cart.promo_code,
            promo_cents=priced.promo_cents,
            total_cents=priced.total_cents,
            gst_rate_bp=shop.gst_rate_bp if shop.gst_registered else None,
            gst_cents=priced.gst_cents,
        )
        if priced
        else None,
        problems=[
            CartProblem(code=problem.code, message=problem.message, item_id=problem.item_id)
            for problem in quote.problems
        ],
    )


def summary_out(order: OrderSummary) -> OrderSummaryOut:
    return OrderSummaryOut(
        id=order.id,
        order_no=format_order_no(order.order_no),
        invoice_no=None if order.invoice_no is None else format_invoice_no(order.invoice_no),
        status=order.status,
        payment_method=order.payment_method,
        total_cents=order.total_cents,
        refunded_cents=order.refunded_cents,
        created_at=order.created_at,
        paid_at=order.paid_at,
    )


@router.post("/cart/quote", responses=errors(*SESSION_WRITE, ErrorCode.VALIDATION))
async def quote_cart(body: CartIn, owner: CurrentOwner, db: Db) -> QuoteOut:
    return quote_out(await orders.quote(db, owner.id, to_cart(body)))


@router.post(
    "/orders",
    status_code=201,
    responses=errors(
        *SESSION_WRITE,
        ErrorCode.IDEMPOTENCY_CONFLICT,
        ErrorCode.VALIDATION,
        ErrorCode.ITEM_UNAVAILABLE,
        ErrorCode.DISCOUNT_TOO_HIGH,
        ErrorCode.ORDER_TOO_LARGE,
        ErrorCode.PROMO_INVALID,
        ErrorCode.PROMO_USED_UP,
        ErrorCode.LIMIT_REACHED,
    ),
)
async def create_order(
    body: CartIn,
    idempotency_key: IdempotencyKey,
    owner: CurrentOwner,
    db: Db,
    settings: CurrentSettings,
) -> OrderOut:
    return order_out(settings, await orders.create(db, owner, to_cart(body), idempotency_key))


@router.get("/orders", responses=errors(*SESSION_READ, ErrorCode.VALIDATION))
async def list_orders(
    filters: Annotated[OrderFilters, Query()], owner: CurrentOwner, db: Db
) -> OrderPage:
    page = await orders.list_page(
        db,
        owner.id,
        from_day=filters.from_day,
        to_day=filters.to_day,
        number=filters.q,
        cursor=filters.cursor,
    )
    return OrderPage(
        orders=[summary_out(order) for order in page.orders],
        next_cursor=page.next_cursor,
        payment_warnings=[warning_out(warning) for warning in page.payment_warnings],
    )


@router.get(
    "/orders/{order_id}", responses=errors(*SESSION_READ, ErrorCode.NOT_FOUND, ErrorCode.VALIDATION)
)
async def get_order(
    order_id: str, owner: CurrentOwner, db: Db, settings: CurrentSettings
) -> OrderOut:
    return order_out(settings, await orders.get(db, owner.id, order_id))


@router.post(
    "/orders/{order_id}/cancel",
    responses=errors(
        *SESSION_WRITE,
        ErrorCode.NOT_FOUND,
        ErrorCode.ORDER_NOT_PENDING,
        ErrorCode.PAYMENT_LIVE,
        ErrorCode.VALIDATION,
        ErrorCode.PAYMENT_UNCERTAIN,
    ),
)
async def cancel_order(
    order_id: str,
    owner: CurrentOwner,
    db: Db,
    settings: CurrentSettings,
    stripe: StripeClient,
) -> OrderOut:
    return order_out(settings, await payments.cancel_order(db, stripe, owner.id, order_id))
