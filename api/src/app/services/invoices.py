import logging

from app.clients.mailjet import Mailjet, MailjetError
from app.config import Settings
from app.db import invoices
from app.db.database import Database
from app.domain.errors import ErrorCode
from app.domain.invoice import MAX_EMAILS, PublicInvoice
from app.domain.invoice_email import write_invoice_email
from app.errors import AppError
from app.services import emails

logger = logging.getLogger(__name__)


def link(settings: Settings, token: str) -> str:
    return f"{settings.app_origin}/invoice#{token}"


async def get_public(db: Database, token: str) -> PublicInvoice:
    invoice = await invoices.find_public(db, token)
    if invoice is None:
        raise AppError(ErrorCode.NOT_FOUND, "This invoice was not found.")
    return invoice


async def email_copy(
    db: Database, settings: Settings, mailjet: Mailjet, token: str, address: str
) -> int:
    """Email the invoice and return how many emails are left. A failed send still counts."""
    invoice = await get_public(db, token)
    if invoice.is_demo_shop:
        raise AppError(ErrorCode.DEMO_LOCKED, "Demo shop invoices cannot be emailed.")

    [counted] = await db.batch([invoices.count_email(token=token, max_count=MAX_EMAILS)])
    if not counted.rows:
        message = "All the emails for this invoice have been used."
        raise AppError(ErrorCode.LIMIT_REACHED, message)

    try:
        content = write_invoice_email(invoice, link(settings, token))
        await emails.send(settings, mailjet, settings.sender_address, address, content)
    except MailjetError as error:
        logger.error("Invoice email failed: %s", error)
        message = "We could not confirm that the email was sent."
        raise AppError(ErrorCode.EMAIL_FAILED, message) from error
    emails_used: int = counted.rows[0]["email_count"]
    return MAX_EMAILS - emails_used
