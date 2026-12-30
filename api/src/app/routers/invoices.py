from typing import Annotated

from fastapi import APIRouter, Header

from app.dependencies import CurrentSettings, Db, MailjetClient
from app.domain.errors import ErrorCode
from app.domain.invoice import PublicInvoice
from app.domain.order import format_invoice_no
from app.domain.times import from_utc_text
from app.routers.responses import errors
from app.schemas.common import Totals
from app.schemas.invoices import (
    InvoiceEmailIn,
    InvoiceEmailOut,
    InvoiceLineOut,
    InvoiceOut,
    InvoiceRefundOut,
)
from app.services import invoices

router = APIRouter(tags=["public invoice"])


InvoiceToken = Annotated[str, Header(alias="X-Invoice-Token", max_length=100)]


@router.get("/public/invoice", responses=errors(ErrorCode.NOT_FOUND, ErrorCode.VALIDATION))
async def get_public_invoice(token: InvoiceToken, db: Db) -> InvoiceOut:
    return _invoice_out(await invoices.get_public(db, token))


@router.post(
    "/public/invoice/email",
    responses=errors(
        ErrorCode.DEMO_LOCKED,
        ErrorCode.NOT_FOUND,
        ErrorCode.VALIDATION,
        ErrorCode.LIMIT_REACHED,
        ErrorCode.EMAIL_FAILED,
    ),
)
async def email_public_invoice(
    token: InvoiceToken,
    body: InvoiceEmailIn,
    settings: CurrentSettings,
    db: Db,
    mailjet: MailjetClient,
) -> InvoiceEmailOut:
    emails_left = await invoices.email_copy(db, settings, mailjet, token, body.email)
    return InvoiceEmailOut(emails_left=emails_left)


def _invoice_out(invoice: PublicInvoice) -> InvoiceOut:
    return InvoiceOut(
        invoice_no=format_invoice_no(invoice.invoice_no),
        issued_at=from_utc_text(invoice.issued_at),
        is_demo_shop=invoice.is_demo_shop,
        shop_name=invoice.shop_name,
        shop_address=invoice.shop_address,
        gst_registered=invoice.gst_registered,
        gst_reg_no=invoice.gst_reg_no,
        lines=[
            InvoiceLineOut(
                name=line.name,
                unit_price_cents=line.unit_price_cents,
                qty=line.qty,
                amount_cents=line.unit_price_cents * line.qty,
            )
            for line in invoice.lines
        ],
        totals=Totals(
            subtotal_cents=invoice.subtotal_cents,
            discount_percent=invoice.discount_percent,
            discount_cents=invoice.discount_cents,
            promo_code=invoice.promo_code,
            promo_cents=invoice.promo_cents,
            total_cents=invoice.total_cents,
            gst_rate_bp=invoice.gst_rate_bp,
            gst_cents=invoice.gst_cents,
        ),
        payment_method=invoice.payment_method,
        refunds=[
            InvoiceRefundOut(
                created_at=from_utc_text(refund.created_at),
                amount_cents=refund.amount_cents,
                gst_cents=refund.gst_cents,
            )
            for refund in invoice.refunds
        ],
        emails_left=invoice.emails_left,
    )
