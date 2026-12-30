from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.schemas.common import Money, RequestBody, Timestamp


class CashPayment(RequestBody):
    received_cents: Money


class PayNowRequest(RequestBody):
    """`stripe` works only in the demo shop. `system` is the shop's own QR."""

    method: Literal["stripe", "system"]


class StripeQr(BaseModel):
    method: Literal["stripe"]
    amount_cents: int
    qr_data: str
    expires_at: Timestamp


class SystemQr(BaseModel):
    """Moves real money. Show "Demo: do not pay" next to it in the demo shop."""

    method: Literal["system"]
    amount_cents: int
    qr_data: str
    reference: str


PayNowQr = Annotated[StripeQr | SystemQr, Field(discriminator="method")]
