from collections import Counter
from datetime import date
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from app.domain.errors import ErrorCode
from app.schemas.common import (
    PaymentMethod,
    Percent,
    Quantity,
    RecordId,
    RequestBody,
    Timestamp,
    Totals,
)
from app.schemas.refunds import RefundOut

OrderStatus = Literal["pending", "paid", "cancelled"]
StripePaymentStatus = Literal["creating", "open", "failed", "cancelled", "succeeded"]


class CartLine(RequestBody):
    item_id: RecordId
    qty: Quantity


class CartIn(RequestBody):
    """Prices are never sent. Repeated item IDs are merged."""

    lines: Annotated[list[CartLine], Field(min_length=1, max_length=500)]
    discount_percent: Percent = 0
    promo_code: Annotated[str, StringConstraints(strip_whitespace=True, max_length=50)] | None = (
        None
    )

    @model_validator(mode="after")
    def check_merged_lines(self) -> Self:
        merged = Counter[str]()
        for line in self.lines:
            merged[line.item_id] += line.qty
        if len(merged) > 50:
            raise ValueError("A sale can have at most 50 different items.")
        if max(merged.values()) > 999:
            raise ValueError("A sale can have at most 999 of one item.")
        return self


class SaleLine(BaseModel):
    """`amount_cents` is unit price times quantity, before discounts."""

    item_id: str
    name: str
    unit_price_cents: int
    qty: int
    amount_cents: int


class CartProblem(BaseModel):
    """`item_id` is set only when the problem is one item."""

    code: Literal[
        ErrorCode.ITEM_UNAVAILABLE,
        ErrorCode.DISCOUNT_TOO_HIGH,
        ErrorCode.ORDER_TOO_LARGE,
        ErrorCode.PROMO_INVALID,
        ErrorCode.PROMO_USED_UP,
    ]
    message: str
    item_id: str | None


class QuoteOut(BaseModel):
    """`totals` is null while there are problems. Unavailable items are left out of `lines`."""

    lines: list[SaleLine]
    totals: Totals | None
    problems: list[CartProblem]


class OrderLineOut(SaleLine):
    """`net_cents` is the line's share of the order total, used for refunds."""

    id: str
    net_cents: int
    refunded_qty: int


class InvoiceLink(BaseModel):
    invoice_no: str
    issued_at: Timestamp
    url: str


class StripePaymentOut(BaseModel):
    status: StripePaymentStatus
    expires_at: Timestamp


class PaymentWarning(BaseModel):
    """Something about an order that its owner must check in Stripe.

    `late_payment`: a payment arrived after the order was cancelled or paid another way.
    `access_lost`: the order was cancelled after the shop removed this app from Stripe, so a
    customer may have paid.
    """

    order_id: str
    order_no: str
    order_status: Literal["paid", "cancelled"]
    amount_cents: int
    reason: Literal["late_payment", "access_lost"]


class OrderSummary(BaseModel):
    id: str
    order_no: str
    invoice_no: str | None
    status: OrderStatus
    payment_method: PaymentMethod | None
    total_cents: int
    refunded_cents: int
    created_at: Timestamp
    paid_at: Timestamp | None
    sold_by: str | None


class OrderOut(BaseModel):
    """`stripe_payment` is the latest Stripe attempt.

    `sold_by` is the email address of who pressed Pay. It is null when unknown and for cashiers.
    """

    id: str
    order_no: str
    status: OrderStatus
    payment_method: PaymentMethod | None
    lines: list[OrderLineOut]
    totals: Totals
    refunded_cents: int
    refunded_gst_cents: int
    cash_received_cents: int | None
    change_cents: int | None
    created_at: Timestamp
    paid_at: Timestamp | None
    sold_by: str | None
    invoice: InvoiceLink | None
    refunds: list[RefundOut]
    stripe_payment: StripePaymentOut | None
    payment_warnings: list[PaymentWarning]


class OrderFilters(BaseModel):
    """Dates are Singapore days, both inclusive. Filters combine."""

    model_config = ConfigDict(extra="forbid")

    from_day: date | None = Field(default=None, alias="from")
    to_day: date | None = Field(default=None, alias="to")
    q: Annotated[str, StringConstraints(strip_whitespace=True, max_length=20)] | None = None
    cursor: Annotated[str, StringConstraints(max_length=200)] | None = None

    @model_validator(mode="after")
    def check_range(self) -> Self:
        if self.from_day and self.to_day and self.to_day < self.from_day:
            raise ValueError("The last day is before the first day.")
        return self


class OrderPage(BaseModel):
    """Newest first. `payment_warnings` covers every order that matches, not only this page."""

    orders: list[OrderSummary]
    next_cursor: str | None
    payment_warnings: list[PaymentWarning]
