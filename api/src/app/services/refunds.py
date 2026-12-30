import hashlib
import json
from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import uuid4

from app.db import refunds
from app.db.database import ConstraintError, Database
from app.domain.errors import DomainError
from app.domain.order import Order, SavedRefund
from app.domain.refunds import PaidLine, Refund, RefundRequestLine, calculate_refund
from app.domain.times import utc_text
from app.errors import AppError, ErrorCode
from app.services.orders import get, save


async def quote(
    db: Database, owner_id: str, order_id: str, lines: Sequence[RefundRequestLine]
) -> tuple[Order, Refund]:
    """Work out a refund without saving it. Also returns the order it was worked out from."""
    order = await get(db, owner_id, order_id)
    return order, _calculate(order, lines)


async def create(
    db: Database,
    owner_id: str,
    order_id: str,
    lines: Sequence[RefundRequestLine],
    *,
    reason: str,
    expected_cents: int,
    idempotency_key: str,
) -> SavedRefund:
    """Record a cash refund, or return the one already made with the same key and details."""
    request_hash = _hash(order_id, lines, reason, expected_cents)
    # Read the order before the key, so a simultaneous repeat is found here or clashes on saving.
    order = await get(db, owner_id, order_id)
    if repeated := await _find_repeated(db, owner_id, idempotency_key, request_hash):
        return repeated

    refund = _calculate(order, lines)
    if refund.amount_cents != expected_cents:
        raise _changed()

    new = refunds.NewRefund(
        id=str(uuid4()),
        refund_no=len(order.refunds) + 1,
        refund=refund,
        line_ids=[str(uuid4()) for _ in refund.lines],
        reason=reason,
        idempotency_key=idempotency_key,
        request_hash=request_hash,
        created_at=utc_text(datetime.now(UTC)),
    )
    writes = refunds.insert(owner_id=owner_id, order_id=order_id, new=new)
    try:
        refunded = await save(db, owner_id, order_id, writes)
    except ConstraintError as error:
        if not refunds.is_clash(error):
            raise
        # A simultaneous repeat breaks both unique keys, and SQLite names only one of them.
        if repeated := await _find_repeated(db, owner_id, idempotency_key, request_hash):
            return repeated
        raise _changed() from error
    return _find(refunded, new.id)


def _calculate(order: Order, lines: Sequence[RefundRequestLine]) -> Refund:
    if order.status != "paid":
        message = "Only a paid order can be refunded."
        raise AppError(ErrorCode.NOTHING_TO_REFUND, message)
    try:
        return calculate_refund(
            [
                PaidLine(line.id, line.qty, line.net_cents, line.refunded_qty)
                for line in order.lines
            ],
            lines,
            refunded_cents=order.refunded_cents,
            refunded_gst_cents=order.refunded_gst_cents,
            gst_rate_bp=order.gst_rate_bp,
        )
    except DomainError as error:
        raise AppError(ErrorCode(error.code), error.message) from error


async def _find_repeated(
    db: Database, owner_id: str, idempotency_key: str, request_hash: str
) -> SavedRefund | None:
    saved = await refunds.find_by_key(db, owner_id=owner_id, idempotency_key=idempotency_key)
    if saved is None:
        return None
    if saved["request_hash"] != request_hash:
        message = "This refund was already sent with different details."
        raise AppError(ErrorCode.IDEMPOTENCY_CONFLICT, message)
    return _find(await get(db, owner_id, saved["order_id"]), saved["id"])


def _find(order: Order, refund_id: str) -> SavedRefund:
    return next(refund for refund in order.refunds if refund.id == refund_id)


def _changed() -> AppError:
    message = "The refund amount has changed. Check it and try again."
    return AppError(ErrorCode.REFUND_CHANGED, message)


def _hash(
    order_id: str, lines: Sequence[RefundRequestLine], reason: str, expected_cents: int
) -> str:
    quantities = sorted([line.order_line_id, line.qty] for line in lines)
    body = json.dumps([order_id, quantities, reason, expected_cents])
    return hashlib.sha256(body.encode()).hexdigest()
