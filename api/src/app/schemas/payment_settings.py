from typing import Annotated, Literal

from pydantic import BaseModel

from app.config import PayNowType
from app.schemas.common import RequestBody, text

StripeStatus = Literal["not_connected", "incomplete", "under_review", "ready"]


class PayNowDetailsIn(RequestBody):
    type: PayNowType
    value: Annotated[str, text(20)]
    display_name: Annotated[str, text(25)]
    is_own_number: Literal[True]


class PayNowDetailsOut(BaseModel):
    """`preview_qr_data` moves real money. Show "Demo: do not pay" next to it in the demo shop."""

    type: PayNowType
    value: str
    display_name: str
    preview_qr_data: str


class PaymentSettingsOut(BaseModel):
    stripe_status: StripeStatus
    paynow: PayNowDetailsOut | None


class StripeOnboardingOut(BaseModel):
    url: str
