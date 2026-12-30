from typing import Literal

from pydantic import BaseModel

from app.domain.user import Role
from app.schemas.common import RecordId, RequestBody, Timestamp


class ShopOut(BaseModel):
    id: str
    shop_name: str
    role: Role
    is_demo: bool
    gst_registered: bool
    max_discount_percent: int


class ShopMembershipOut(BaseModel):
    id: str
    shop_name: str
    role: Role


class ReceivedInvitationOut(BaseModel):
    id: str
    shop_name: str
    expires_at: Timestamp


class MeOut(BaseModel):
    """`shop` is the current one. `email` is null for a visitor of the demo shop.

    `invitations` holds the open ones for this email address.
    """

    email: str | None
    shop: ShopOut | None
    shops: list[ShopMembershipOut]
    invitations: list[ReceivedInvitationOut]


class DemoStart(RequestBody):
    role: Role = "owner"


class ShopSwitch(RequestBody):
    shop_id: RecordId


class AccountDelete(RequestBody):
    confirm: Literal["DELETE"]
