from app.db.database import ConstraintError, Database, Row, Statement
from app.domain.stripe import PaymentAttempt

SELECT_ATTEMPT = """
SELECT a.id, a.order_id, o.owner_id, a.stripe_account_id, a.payment_intent_id, a.amount_cents,
  a.status, a.created_at
FROM payment_attempts a JOIN orders o ON o.id = a.order_id
"""


def insert(*, attempt_id: str, owner_id: str, order_id: str, created_at: str) -> Statement:
    """Start an attempt if the order is unpaid and the demo shop's Stripe account is ready.

    A second live attempt for the order breaks a constraint.
    """
    return Statement(
        """
        INSERT INTO payment_attempts
          (id, order_id, stripe_account_id, amount_cents, status, created_at)
        SELECT ?, o.id, w.stripe_account_id, o.total_cents, 'creating', ?
        FROM orders o JOIN owners w ON w.id = o.owner_id
        WHERE o.id = ? AND o.owner_id = ? AND o.status = 'pending'
          AND w.is_demo = 1 AND w.stripe_linked = 1 AND w.stripe_status = 'ready'
        """,
        (attempt_id, created_at, order_id, owner_id),
    )


def is_already_live(error: ConstraintError) -> bool:
    return error.kind == "UNIQUE" and "payment_attempts.order_id" in error.detail


def set_open(attempt_id: str, payment_intent_id: str) -> Statement:
    """Save the PaymentIntent, unless the attempt was paid or closed in the meantime."""
    return Statement(
        """
        UPDATE payment_attempts SET status = 'open', payment_intent_id = ?
        WHERE id = ? AND status = 'creating'
        """,
        (payment_intent_id, attempt_id),
    )


def set_failed(attempt_id: str, payment_intent_id: str) -> Statement:
    return Statement(
        """
        UPDATE payment_attempts SET status = 'failed', payment_intent_id = ?
        WHERE id = ? AND status IN ('creating', 'open')
        """,
        (payment_intent_id, attempt_id),
    )


def set_cancelled(attempt_id: str) -> Statement:
    return Statement(
        """
        UPDATE payment_attempts SET status = 'cancelled'
        WHERE id = ? AND status IN ('creating', 'open', 'failed')
        """,
        (attempt_id,),
    )


def set_access_lost(attempt_id: str) -> Statement:
    """Close an attempt whose payment Stripe no longer lets us see. Its order shows a warning."""
    return Statement(
        """
        UPDATE payment_attempts SET status = 'cancelled', access_lost = 1
        WHERE id = ? AND status IN ('creating', 'open', 'failed')
        """,
        (attempt_id,),
    )


def select(attempt_id: str) -> Statement:
    return Statement(f"{SELECT_ATTEMPT} WHERE a.id = ?", (attempt_id,))


async def find(db: Database, attempt_id: str) -> PaymentAttempt | None:
    """Find an attempt of any shop, for the webhook. The caller checks the Stripe account."""
    row = await db.fetch_one(select(attempt_id))
    return to_attempt(row) if row else None


async def find_live(db: Database, *, owner_id: str, order_id: str) -> PaymentAttempt | None:
    row = await db.fetch_one(
        Statement(
            f"""
            {SELECT_ATTEMPT}
            WHERE a.order_id = ? AND o.owner_id = ? AND a.status IN ('creating', 'open', 'failed')
            """,
            (order_id, owner_id),
        )
    )
    return to_attempt(row) if row else None


async def list_live(db: Database, *, owner_id: str, limit: int) -> list[PaymentAttempt]:
    rows = await db.fetch_all(
        Statement(
            f"""
            {SELECT_ATTEMPT}
            WHERE o.owner_id = ? AND a.status IN ('creating', 'open', 'failed') LIMIT ?
            """,
            (owner_id, limit),
        )
    )
    return [to_attempt(row) for row in rows]


def to_attempt(row: Row) -> PaymentAttempt:
    return PaymentAttempt(**row)
