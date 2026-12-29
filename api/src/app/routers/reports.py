from typing import Annotated

from fastapi import APIRouter, Query

from app.errors import ErrorCode, NotBuiltYet
from app.routers.responses import SESSION_READ, errors
from app.schemas.reports import ReportRange, SalesReport

router = APIRouter(tags=["reports"])


@router.get("/reports/sales", responses=errors(*SESSION_READ, ErrorCode.VALIDATION))
async def get_sales_report(days: Annotated[ReportRange, Query()]) -> SalesReport:
    raise NotBuiltYet
