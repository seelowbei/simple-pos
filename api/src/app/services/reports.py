from datetime import date

from app.db import reports
from app.db.database import Database
from app.domain.report import SalesFigures
from app.domain.times import singapore_day_end, singapore_day_start


async def sales(db: Database, owner_id: str, from_day: date, to_day: date) -> SalesFigures:
    return await reports.sales_figures(
        db,
        owner_id=owner_id,
        first_second=singapore_day_start(from_day),
        last_second=singapore_day_end(to_day),
    )
