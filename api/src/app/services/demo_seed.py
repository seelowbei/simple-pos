"""The demo shop's invented items, promo codes and past orders."""

import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import uuid4

from app.db import items, order_status, orders, promos, refunds
from app.db.database import Statement
from app.domain.order import PaymentMethod
from app.domain.pricing import CartLine, Promo, quote_cart
from app.domain.promo import PromoCode
from app.domain.refunds import PaidLine, RefundRequestLine, calculate_refund
from app.domain.shop_settings import ShopSettings
from app.domain.times import utc_text
from app.services.payments import INVOICE_TOKEN_BYTES

# Name, SKU, price in cents, and the drawing in web/public/demo-items.
ITEMS = [
    ("Kopi O", "DR-01", 160, "kopi-o"),
    ("Teh tarik", "DR-02", 190, "teh-tarik"),
    ("Kopi C", "DR-03", 180, "kopi-c"),
    ("Milo dinosaur", "DR-04", 380, "milo-dinosaur"),
    ("Bandung", "DR-05", 240, "bandung"),
    ("Barley water", "DR-06", 170, None),
    ("Iced lemon tea", "DR-07", 220, "iced-lemon-tea"),
    ("Sugar cane", "DR-08", 250, "sugar-cane"),
    ("Kaya toast set", "FD-01", 480, "kaya-toast-set"),
    ("Curry puff", "FD-02", 220, "curry-puff"),
    ("Soft-boiled eggs", "FD-03", 200, "soft-boiled-eggs"),
    ("Nasi lemak", "FD-04", 550, "nasi-lemak"),
    ("Mee siam", "FD-05", 490, "mee-siam"),
    ("Pandan cake", "FD-06", 280, "pandan-cake"),
    ("Laksa", "FD-07", 580, "laksa"),
    ("Popiah", "FD-08", 320, "popiah"),
    ("Ondeh ondeh", "FD-09", 260, "ondeh-ondeh"),
    ("Chicken rice", "FD-10", 520, "chicken-rice"),
]

PROMOS = {
    "WELCOME2": Promo("fixed", 200, max_uses=100, min_spend_cents=1000),
    "KOPI10": Promo("percent", 10),
    "OLDMENU": Promo("percent", 15, active=False),
}


@dataclass(frozen=True, slots=True)
class PastOrder:
    """`cart` and `refund` are quantities by SKU. An order without a payment was cancelled."""

    age: timedelta
    cart: dict[str, int]
    payment: PaymentMethod | None = "cash"
    discount_percent: int = 0
    promo: str | None = None
    received_cents: int | None = None
    refund: dict[str, int] | None = None


# Oldest first, so the order numbers follow the dates.
ORDERS = [
    PastOrder(timedelta(days=6, hours=18), {"DR-01": 2, "FD-01": 1}, received_cents=1000),
    PastOrder(timedelta(days=5, hours=15), {"FD-07": 2, "DR-07": 2}, "paynow_manual"),
    PastOrder(
        timedelta(days=4, hours=20), {"FD-04": 2, "DR-02": 2}, promo="WELCOME2", received_cents=2000
    ),
    PastOrder(timedelta(days=4, hours=14), {"FD-06": 4}, discount_percent=10, received_cents=1010),
    PastOrder(
        timedelta(days=3, hours=16),
        {"FD-10": 3, "DR-08": 3},
        received_cents=5000,
        refund={"DR-08": 1},
    ),
    PastOrder(timedelta(days=2, hours=19), {"DR-03": 1, "FD-03": 1}, "paynow_manual"),
    PastOrder(timedelta(days=2, hours=13), {"FD-09": 2}, None),
    PastOrder(
        timedelta(days=1, hours=17),
        {"DR-01": 2, "DR-02": 1, "FD-01": 1, "FD-02": 3},
        discount_percent=10,
        promo="WELCOME2",
        received_cents=1300,
    ),
    PastOrder(timedelta(hours=19), {"DR-04": 1, "FD-08": 2}, "paynow_manual", promo="KOPI10"),
    PastOrder(
        timedelta(hours=14),
        {"FD-02": 2, "DR-05": 1},
        received_cents=700,
        refund={"FD-02": 2, "DR-05": 1},
    ),
]


def insert(owner_id: str, shop: ShopSettings, now: datetime) -> list[Statement]:
    """Put this in a batch, after the shop is created and its old data is deleted."""
    item_ids = {sku: str(uuid4()) for _, sku, _, _ in ITEMS}
    codes = {code: PromoCode(str(uuid4()), code, promo) for code, promo in PROMOS.items()}
    statements = [
        items.insert(
            item_id=item_ids[sku],
            owner_id=owner_id,
            name=name,
            sku=sku,
            price_cents=price_cents,
            image_id=image_id,
        )
        for name, sku, price_cents, image_id in ITEMS
    ]
    statements += [
        promos.insert(
            promo_id=saved.id,
            owner_id=owner_id,
            code=saved.code,
            terms={
                "type": saved.promo.type,
                "value": saved.promo.value,
                "max_uses": saved.promo.max_uses,
                "min_spend_cents": saved.promo.min_spend_cents,
                "active": int(saved.promo.active),
            },
        )
        for saved in codes.values()
    ]
    for past in ORDERS:
        promo = codes[past.promo] if past.promo else None
        statements += _insert_order(owner_id, shop, past, item_ids, promo, now)
    return statements


def _insert_order(
    owner_id: str,
    shop: ShopSettings,
    past: PastOrder,
    item_ids: dict[str, str],
    promo: PromoCode | None,
    now: datetime,
) -> list[Statement]:
    names = {item_ids[sku]: name for name, sku, _, _ in ITEMS}
    priced = quote_cart(
        [CartLine(item_ids[sku], qty) for sku, qty in past.cart.items()],
        {item_ids[sku]: price_cents for _, sku, price_cents, _ in ITEMS},
        discount_percent=past.discount_percent,
        max_discount_percent=shop.max_discount_percent,
        promo=promo.promo if promo else None,
        gst_rate_bp=shop.gst_rate_bp,
        now=now,
    ).priced
    assert priced is not None
    order_id = str(uuid4())
    created_at = now - past.age
    lines = [
        orders.NewLine(
            id=str(uuid4()),
            line_no=line.line_no,
            item_id=line.item_id,
            name=names[line.item_id],
            unit_price_cents=line.unit_price_cents,
            qty=line.qty,
            net_cents=line.net_cents,
        )
        for line in priced.lines
    ]
    statements = [promos.claim_use(owner_id=owner_id, promo_id=promo.id)] if promo else []
    statements += orders.insert(
        order_id=order_id,
        owner_id=owner_id,
        idempotency_key=str(uuid4()),
        request_hash="seed",
        shop=shop,
        promo=promo,
        discount_percent=past.discount_percent,
        cart=priced,
        lines=lines,
        sold_by_user_id=None,
        created_at=utc_text(created_at),
    )
    if past.payment is None:
        return statements + order_status.cancel(owner_id=owner_id, order_id=order_id)

    received = past.received_cents
    statements += order_status.mark_paid(
        owner_id=owner_id,
        order_id=order_id,
        payment_method=past.payment,
        invoice_id=str(uuid4()),
        invoice_token=secrets.token_urlsafe(INVOICE_TOKEN_BYTES),
        paid_at=utc_text(created_at + timedelta(minutes=1)),
        cash_received_cents=received,
        change_cents=None if received is None else received - priced.total_cents,
        attempt_id=None,
        payment_intent_id=None,
    )
    if past.refund:
        refund = calculate_refund(
            [PaidLine(line.id, line.qty, line.net_cents, 0) for line in lines],
            [
                RefundRequestLine(line.id, past.refund[sku])
                for sku, line in zip(past.cart, lines, strict=True)
                if sku in past.refund
            ],
            refunded_cents=0,
            refunded_gst_cents=0,
            gst_rate_bp=shop.gst_rate_bp,
        )
        new = refunds.NewRefund(
            id=str(uuid4()),
            refund_no=1,
            refund=refund,
            line_ids=[str(uuid4()) for _ in refund.lines],
            reason="Wrong item",
            idempotency_key=str(uuid4()),
            request_hash="seed",
            created_at=utc_text(created_at + timedelta(minutes=30)),
        )
        statements += refunds.insert(owner_id=owner_id, order_id=order_id, new=new)
    return statements
