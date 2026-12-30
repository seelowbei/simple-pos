from fastapi import APIRouter

from app.dependencies import CurrentOwner, Db
from app.domain.errors import ErrorCode
from app.domain.refunds import RefundRequestLine
from app.routers.order_out import refund_out
from app.routers.responses import OWNER_WRITE, errors
from app.schemas.common import IdempotencyKey
from app.schemas.refunds import (
    RefundCreate,
    RefundLineOut,
    RefundOut,
    RefundQuoteIn,
    RefundQuoteOut,
)
from app.services import refunds

router = APIRouter(tags=["refunds"])


def to_lines(body: RefundQuoteIn) -> list[RefundRequestLine]:
    return [RefundRequestLine(line.line_id, line.qty) for line in body.lines]


@router.post(
    "/orders/{order_id}/refunds/quote",
    responses=errors(
        *OWNER_WRITE, ErrorCode.NOT_FOUND, ErrorCode.VALIDATION, ErrorCode.NOTHING_TO_REFUND
    ),
)
async def quote_refund(
    order_id: str, body: RefundQuoteIn, owner: CurrentOwner, db: Db
) -> RefundQuoteOut:
    order, refund = await refunds.quote(db, owner.id, order_id, to_lines(body))
    names = {line.id: line.name for line in order.lines}
    return RefundQuoteOut(
        lines=[
            RefundLineOut(
                line_id=line.order_line_id,
                name=names[line.order_line_id],
                qty=line.qty,
                amount_cents=line.amount_cents,
            )
            for line in refund.lines
        ],
        amount_cents=refund.amount_cents,
        gst_cents=refund.gst_cents,
    )


@router.post(
    "/orders/{order_id}/refunds",
    status_code=201,
    responses=errors(
        *OWNER_WRITE,
        ErrorCode.NOT_FOUND,
        ErrorCode.REFUND_CHANGED,
        ErrorCode.IDEMPOTENCY_CONFLICT,
        ErrorCode.VALIDATION,
        ErrorCode.NOTHING_TO_REFUND,
    ),
)
async def create_refund(
    order_id: str,
    body: RefundCreate,
    idempotency_key: IdempotencyKey,
    owner: CurrentOwner,
    db: Db,
) -> RefundOut:
    refund = await refunds.create(
        db,
        owner.id,
        order_id,
        to_lines(body),
        reason=body.reason,
        expected_cents=body.expected_cents,
        idempotency_key=idempotency_key,
    )
    return refund_out(refund)
