from pydantic import BaseModel


class ShopOut(BaseModel):
    shop_name: str
    is_demo: bool
    gst_registered: bool
    max_discount_percent: int
