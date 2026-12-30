from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Literal

from app.domain.times import utc_text

type OrderStatus = Literal["pending", "paid", "cancelled"]
type PaymentMethod = Literal["cash", "paynow_stripe", "paynow_manual", "none"]
type AttemptStatus = Literal["creating", "open", "failed", "cancelled", "succeeded"]

STRIPE_QR_LIFETIME = timedelta(hours=1)


@dataclass(frozen=True, slots=True)
class OrderLine:
    id: str
    item_id: str
    name: str
    unit_price_cents: int
    qty: int
    net_cents: int
    refunded_qty: int


@dataclass(frozen=True, slots=True)
class Invoice:
    invoice_no: int
    token: str
    issued_at: str


@dataclass(frozen=True, slots=True)
class SavedRefundLine:
    order_line_id: str
    name: str
    qty: int
    amount_cents: int


@dataclass(frozen=True, slots=True)
class SavedRefund:
    id: str
    refund_no: int
    lines: tuple[SavedRefundLine, ...]
    amount_cents: int
    gst_cents: int
    reason: str
    created_at: str


@dataclass(frozen=True, slots=True)
class StripeAttempt:
    status: AttemptStatus
    created_at: str

    @property
    def expires_at(self) -> str:
        created = datetime.strptime(self.created_at, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC)
        return utc_text(created + STRIPE_QR_LIFETIME)


@dataclass(frozen=True, slots=True)
class PaymentWarning:
    """A Stripe payment that arrived after the order was cancelled or paid another way."""

    order_id: str
    order_no: int
    order_status: Literal["paid", "cancelled"]
    amount_cents: int


@dataclass(frozen=True, slots=True)
class Order:
    """`stripe_attempt` is the latest one."""

    id: str
    order_no: int
    status: OrderStatus
    payment_method: PaymentMethod | None
    subtotal_cents: int
    discount_percent: int
    discount_cents: int
    promo_code: str | None
    promo_cents: int
    total_cents: int
    gst_rate_bp: int | None
    gst_cents: int
    refunded_cents: int
    refunded_gst_cents: int
    cash_received_cents: int | None
    change_cents: int | None
    created_at: str
    paid_at: str | None
    lines: tuple[OrderLine, ...]
    invoice: Invoice | None
    refunds: tuple[SavedRefund, ...]
    stripe_attempt: StripeAttempt | None
    payment_warnings: tuple[PaymentWarning, ...]


@dataclass(frozen=True, slots=True)
class OrderSummary:
    id: str
    order_no: int
    invoice_no: int | None
    status: OrderStatus
    payment_method: PaymentMethod | None
    total_cents: int
    refunded_cents: int
    created_at: str
    paid_at: str | None


def format_order_no(order_no: int) -> str:
    return f"ORD-{order_no:06d}"


def format_invoice_no(invoice_no: int) -> str:
    return f"INV-{invoice_no:06d}"
