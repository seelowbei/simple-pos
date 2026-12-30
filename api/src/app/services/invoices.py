from app.db import invoices
from app.db.database import Database
from app.domain.invoice import PublicInvoice
from app.errors import AppError, ErrorCode


async def get_public(db: Database, token: str) -> PublicInvoice:
    invoice = await invoices.find_public(db, token)
    if invoice is None:
        raise AppError(ErrorCode.NOT_FOUND, "This invoice was not found.")
    return invoice
