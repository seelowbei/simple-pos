from dataclasses import dataclass

from app.domain.order import PaymentMethod

MAX_EMAILS = 3
MAX_EMAILS_PER_DAY = 50


@dataclass(frozen=True, slots=True)
class InvoiceLine:
    name: str
    unit_price_cents: int
    qty: int


@dataclass(frozen=True, slots=True)
class InvoiceRefund:
    created_at: str
    amount_cents: int
    gst_cents: int


@dataclass(frozen=True, slots=True)
class PublicInvoice:
    """What anyone with the link may see, except `owner_id`, which the API never returns.

    The shop's details are those saved on the order.
    """

    owner_id: str
    invoice_no: int
    issued_at: str
    email_count: int
    is_demo_shop: bool
    shop_name: str
    shop_address: str | None
    gst_registered: bool
    gst_reg_no: str | None
    payment_method: PaymentMethod
    subtotal_cents: int
    discount_percent: int
    discount_cents: int
    promo_code: str | None
    promo_cents: int
    total_cents: int
    gst_rate_bp: int | None
    gst_cents: int
    lines: tuple[InvoiceLine, ...]
    refunds: tuple[InvoiceRefund, ...]

    @property
    def emails_left(self) -> int:
        return 0 if self.is_demo_shop else MAX_EMAILS - self.email_count
