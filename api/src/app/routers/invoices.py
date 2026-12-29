from typing import Annotated

from fastapi import APIRouter, Header

from app.errors import ErrorCode, NotBuiltYet
from app.routers.responses import errors
from app.schemas.invoices import InvoiceEmailIn, InvoiceEmailOut, InvoiceOut

router = APIRouter(tags=["public invoice"])


InvoiceToken = Annotated[str, Header(alias="X-Invoice-Token", max_length=100)]


@router.get("/public/invoice", responses=errors(ErrorCode.NOT_FOUND, ErrorCode.VALIDATION))
async def get_public_invoice(token: InvoiceToken) -> InvoiceOut:
    raise NotBuiltYet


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
async def email_public_invoice(token: InvoiceToken, body: InvoiceEmailIn) -> InvoiceEmailOut:
    raise NotBuiltYet
