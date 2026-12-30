from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, timedelta

from app.domain.order import PaymentMethod


@dataclass(frozen=True, slots=True)
class MethodTotals:
    """The paid orders of one payment method, before refunds."""

    method: PaymentMethod
    subtotal_cents: int
    discounts_cents: int
    total_cents: int
    gst_cents: int


@dataclass(frozen=True, slots=True)
class RefundTotals:
    amount_cents: int
    gst_cents: int


@dataclass(frozen=True, slots=True)
class ItemSales:
    item_id: str
    name: str
    qty: int
    net_sales_cents: int


@dataclass(frozen=True, slots=True)
class PromoSales:
    code: str
    order_count: int
    discount_cents: int


@dataclass(frozen=True, slots=True)
class SalesFigures:
    """`net_by_day` has only the Singapore days with a sale or refund, as `YYYY-MM-DD`."""

    methods: Sequence[MethodTotals]
    refunds: RefundTotals
    net_by_day: Mapping[str, int]
    items: Sequence[ItemSales]
    promos: Sequence[PromoSales]

    @property
    def gross_sales_cents(self) -> int:
        return sum(method.subtotal_cents for method in self.methods)

    @property
    def discounts_cents(self) -> int:
        return sum(method.discounts_cents for method in self.methods)

    @property
    def net_sales_cents(self) -> int:
        return self.gross_sales_cents - self.discounts_cents - self.refunds.amount_cents

    @property
    def sales_gst_cents(self) -> int:
        return sum(method.gst_cents for method in self.methods)

    @property
    def cash_sales_cents(self) -> int:
        return sum(method.total_cents for method in self.methods if method.method == "cash")


def every_day(
    net_by_day: Mapping[str, int], from_day: date, to_day: date
) -> list[tuple[date, int]]:
    """Net sales for each day in the range, both ends included, with 0 for quiet days."""
    count = (to_day - from_day).days + 1
    days = [from_day + timedelta(days=n) for n in range(count)]
    return [(day, net_by_day.get(day.isoformat(), 0)) for day in days]
