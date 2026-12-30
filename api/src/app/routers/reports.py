from typing import Annotated

from fastapi import APIRouter, Query

from app.dependencies import CurrentOwner, Db
from app.domain.errors import ErrorCode
from app.domain.report import SalesFigures, every_day
from app.routers.responses import OWNER_READ, errors
from app.schemas.reports import (
    DaySales,
    ItemSales,
    MethodSales,
    PromoSales,
    ReportRange,
    SalesAndRefunds,
    SalesReport,
)
from app.services import reports

router = APIRouter(tags=["reports"])


def sales_and_refunds(sales_cents: int, refunds_cents: int) -> SalesAndRefunds:
    return SalesAndRefunds(
        sales_cents=sales_cents,
        refunds_cents=refunds_cents,
        net_cents=sales_cents - refunds_cents,
    )


def report_out(figures: SalesFigures, days: ReportRange) -> SalesReport:
    refunds = figures.refunds
    return SalesReport(
        gross_sales_cents=figures.gross_sales_cents,
        discounts_cents=figures.discounts_cents,
        refunds_cents=refunds.amount_cents,
        net_sales_cents=figures.net_sales_cents,
        by_day=[
            DaySales(day=day, net_sales_cents=cents)
            for day, cents in every_day(figures.net_by_day, days.from_day, days.to_day)
        ],
        by_item=[
            ItemSales(
                item_id=item.item_id,
                name=item.name,
                qty=item.qty,
                net_sales_cents=item.net_sales_cents,
            )
            for item in figures.items
        ],
        by_payment_method=[
            MethodSales(method=method.method, total_cents=method.total_cents)
            for method in figures.methods
        ],
        by_promo_code=[
            PromoSales(
                code=promo.code,
                order_count=promo.order_count,
                discount_cents=promo.discount_cents,
            )
            for promo in figures.promos
        ],
        gst=sales_and_refunds(figures.sales_gst_cents, refunds.gst_cents),
        cash=sales_and_refunds(figures.cash_sales_cents, refunds.amount_cents),
    )


@router.get("/reports/sales", responses=errors(*OWNER_READ, ErrorCode.VALIDATION))
async def get_sales_report(
    days: Annotated[ReportRange, Query()], owner: CurrentOwner, db: Db
) -> SalesReport:
    figures = await reports.sales(db, owner.id, days.from_day, days.to_day)
    return report_out(figures, days)
