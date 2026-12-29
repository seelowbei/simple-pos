from typing import Annotated

from pydantic import BaseModel, StringConstraints

from app.schemas.common import PaymentMethod, RequestBody, Timestamp, Totals


class InvoiceLineOut(BaseModel):
    name: str
    unit_price_cents: int
    qty: int
    amount_cents: int


class InvoiceRefundOut(BaseModel):
    created_at: Timestamp
    amount_cents: int
    gst_cents: int


class InvoiceOut(BaseModel):
    """Holds no internal IDs. `emails_left` is always 0 for the demo shop."""

    invoice_no: str
    issued_at: Timestamp
    is_demo_shop: bool
    shop_name: str
    shop_address: str | None
    gst_registered: bool
    gst_reg_no: str | None
    lines: list[InvoiceLineOut]
    totals: Totals
    payment_method: PaymentMethod
    refunds: list[InvoiceRefundOut]
    emails_left: int


class InvoiceEmailIn(RequestBody):
    email: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
        ),
    ]


class InvoiceEmailOut(BaseModel):
    emails_left: int
