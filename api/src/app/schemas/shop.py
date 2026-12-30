from typing import Literal

from pydantic import BaseModel

from app.domain.user import Role
from app.schemas.common import RequestBody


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


class MeOut(BaseModel):
    """`shop` is the current one. `email` is null for a visitor of the demo shop."""

    email: str | None
    shop: ShopOut | None
    shops: list[ShopMembershipOut]


class DemoStart(RequestBody):
    role: Role = "owner"


class AccountDelete(RequestBody):
    confirm: Literal["DELETE"]
