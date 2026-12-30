from datetime import date
from typing import Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.common import PaymentMethod

MAX_REPORT_DAYS = 366


class ReportRange(BaseModel):
    """Singapore days, both inclusive."""

    model_config = ConfigDict(extra="forbid")

    from_day: date = Field(alias="from")
    to_day: date = Field(alias="to")

    @model_validator(mode="after")
    def check_range(self) -> Self:
        if self.to_day < self.from_day:
            raise ValueError("The last day is before the first day.")
        if (self.to_day - self.from_day).days >= MAX_REPORT_DAYS:
            raise ValueError(f"A report can cover at most {MAX_REPORT_DAYS} days.")
        return self


class SalesAndRefunds(BaseModel):
    """`net_cents` is sales less refunds."""

    sales_cents: int
    refunds_cents: int
    net_cents: int


class DaySales(BaseModel):
    day: date
    net_sales_cents: int


class ItemSales(BaseModel):
    item_id: str
    name: str
    qty: int
    net_sales_cents: int


class MethodSales(BaseModel):
    method: PaymentMethod
    total_cents: int


class PromoSales(BaseModel):
    code: str
    order_count: int
    discount_cents: int


class SalesReport(BaseModel):
    """Discounts and refunds are positive amounts. Net figures can be negative.

    `by_day` has every day in the range. `by_item` is sorted by net sales, highest first.
    """

    gross_sales_cents: int
    discounts_cents: int
    refunds_cents: int
    net_sales_cents: int
    by_day: list[DaySales]
    by_item: list[ItemSales]
    by_payment_method: list[MethodSales]
    by_promo_code: list[PromoSales]
    gst: SalesAndRefunds
    cash: SalesAndRefunds
