import json
from collections.abc import Sequence
from dataclasses import dataclass

from app.db.database import ConstraintError, Database, Row, Statement
from app.domain.refunds import Refund


@dataclass(frozen=True, slots=True)
class NewRefund:
    """`refund_no` is one more than the number of refunds the amounts were worked out from."""

    id: str
    refund_no: int
    refund: Refund
    line_ids: Sequence[str]
    reason: str
    idempotency_key: str
    request_hash: str
    created_at: str


def insert(*, owner_id: str, order_id: str, new: NewRefund) -> list[Statement]:
    """Save the refund and add it to the running amounts on the order and its lines.

    If the paid order is not found, the lines have no refund to belong to and the batch fails.
    """
    # One JSON parameter, because 50 lines need more than D1's 100 parameters.
    lines = json.dumps(
        [
            [line_id, line.order_line_id, line.qty, line.amount_cents]
            for line_id, line in zip(new.line_ids, new.refund.lines, strict=True)
        ]
    )
    return [
        Statement(
            """
            INSERT INTO refunds
              (id, owner_id, order_id, refund_no, idempotency_key, request_hash, amount_cents,
              gst_cents, reason, created_at)
            SELECT ?, owner_id, id, ?, ?, ?, ?, ?, ?, ?
            FROM orders WHERE id = ? AND owner_id = ? AND status = 'paid'
            """,
            (
                new.id,
                new.refund_no,
                new.idempotency_key,
                new.request_hash,
                new.refund.amount_cents,
                new.refund.gst_cents,
                new.reason,
                new.created_at,
                order_id,
                owner_id,
            ),
        ),
        Statement(
            """
            INSERT INTO refund_lines (id, refund_id, order_line_id, qty, amount_cents)
            SELECT value ->> 0, ?, value ->> 1, value ->> 2, value ->> 3 FROM json_each(?)
            """,
            (new.id, lines),
        ),
        Statement(
            """
            UPDATE order_lines SET refunded_qty = refunded_qty + (new.value ->> 2)
            FROM json_each(?) AS new
            WHERE order_lines.id = new.value ->> 1 AND order_lines.order_id = ?
            """,
            (lines, order_id),
        ),
        Statement(
            """
            UPDATE orders
            SET refunded_cents = refunded_cents + ?, refunded_gst_cents = refunded_gst_cents + ?
            WHERE id = ? AND owner_id = ?
            """,
            (new.refund.amount_cents, new.refund.gst_cents, order_id, owner_id),
        ),
    ]


def is_clash(error: ConstraintError) -> bool:
    """Whether another refund took the same refund number or idempotency key."""
    return error.kind == "UNIQUE" and "refunds." in error.detail


async def find_by_key(db: Database, *, owner_id: str, idempotency_key: str) -> Row | None:
    """Return the `id`, `order_id` and `request_hash` of the refund made with this key."""
    return await db.fetch_one(
        Statement(
            """
            SELECT id, order_id, request_hash FROM refunds
            WHERE owner_id = ? AND idempotency_key = ?
            """,
            (owner_id, idempotency_key),
        )
    )
