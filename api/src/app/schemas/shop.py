from typing import Literal

from pydantic import BaseModel

from app.schemas.common import RequestBody


class ShopOut(BaseModel):
    shop_name: str
    is_demo: bool
    gst_registered: bool
    max_discount_percent: int


class AccountDelete(RequestBody):
    confirm: Literal["DELETE"]
