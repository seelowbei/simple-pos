from fastapi import APIRouter

from app.errors import ErrorCode, NotBuiltYet
from app.routers.responses import SESSION_WRITE, errors
from app.schemas.common import IdempotencyKey
from app.schemas.refunds import RefundCreate, RefundOut, RefundQuoteIn, RefundQuoteOut

router = APIRouter(tags=["refunds"])


@router.post(
    "/orders/{order_id}/refunds/quote",
    responses=errors(
        *SESSION_WRITE, ErrorCode.NOT_FOUND, ErrorCode.VALIDATION, ErrorCode.NOTHING_TO_REFUND
    ),
)
async def quote_refund(order_id: str, body: RefundQuoteIn) -> RefundQuoteOut:
    raise NotBuiltYet


@router.post(
    "/orders/{order_id}/refunds",
    status_code=201,
    responses=errors(
        *SESSION_WRITE,
        ErrorCode.NOT_FOUND,
        ErrorCode.REFUND_CHANGED,
        ErrorCode.IDEMPOTENCY_CONFLICT,
        ErrorCode.VALIDATION,
        ErrorCode.NOTHING_TO_REFUND,
    ),
)
async def create_refund(
    order_id: str, body: RefundCreate, idempotency_key: IdempotencyKey
) -> RefundOut:
    raise NotBuiltYet
