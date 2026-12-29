from typing import Annotated

from pydantic import BaseModel, Field

from app.schemas.common import BasisPoints, Percent, RequestBody, omitted, text


class SettingsUpdate(RequestBody):
    shop_name: Annotated[str, text(100)] = Field(default_factory=omitted)
    shop_address: Annotated[str, text(200)] | None = Field(default_factory=omitted)
    gst_registered: bool = Field(default_factory=omitted)
    gst_reg_no: Annotated[str, text(20)] | None = Field(default_factory=omitted)
    gst_rate_bp: BasisPoints = Field(default_factory=omitted)
    max_discount_percent: Percent = Field(default_factory=omitted)


class SettingsOut(BaseModel):
    shop_name: str
    shop_address: str | None
    gst_registered: bool
    gst_reg_no: str | None
    gst_rate_bp: int
    max_discount_percent: int
