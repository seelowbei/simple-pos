from typing import Annotated, Literal

from pydantic import BaseModel

from app.domain.paynow_qr import PayNowType
from app.schemas.common import RequestBody, text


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
    """`stripe_ready` is always false outside the demo shop."""

    stripe_ready: bool
    paynow: PayNowDetailsOut | None
