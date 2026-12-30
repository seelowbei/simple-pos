"""The writes to an unpaid order. Each repeats one guard in every statement."""

from app.db.database import Statement
from app.domain.order import PaymentMethod

# The live statuses must match the `one_live_attempt` index.
UNPAID_ORDER = """
SELECT o.id FROM orders o
WHERE o.id = ? AND o.owner_id = ? AND o.status = 'pending' AND NOT EXISTS (
  SELECT 1 FROM payment_attempts a
  WHERE a.order_id = o.id AND a.status IN ('creating', 'open', 'failed') AND a.id IS NOT ?
)
"""


def mark_paid(
    *,
    owner_id: str,
    order_id: str,
    payment_method: PaymentMethod,
    invoice_id: str,
    invoice_token: str,
    paid_at: str,
    cash_received_cents: int | None,
    change_cents: int | None,
    attempt_id: str | None,
    payment_intent_id: str | None,
) -> list[Statement]:
    """Pay the order and create its invoice, or change nothing if the guard does not hold.

    `attempt_id` is the Stripe attempt being paid, the only one that may be live. It is saved as
    `succeeded` even if the order was already cancelled or paid another way.
    """
    guard = (order_id, owner_id, attempt_id)
    statements = [
        Statement(
            f"""
            INSERT INTO invoices (id, owner_id, order_id, invoice_no, token, issued_at)
            SELECT ?, w.id, o.id, w.next_invoice_no, ?, ?
            FROM orders o JOIN owners w ON w.id = o.owner_id
            WHERE o.id = ({UNPAID_ORDER})
            """,
            (invoice_id, invoice_token, paid_at, *guard),
        ),
        Statement(
            f"""
            UPDATE owners SET next_invoice_no = next_invoice_no + 1
            WHERE id = ? AND EXISTS ({UNPAID_ORDER})
            """,
            (owner_id, *guard),
        ),
    ]
    statements.append(
        Statement(
            f"""
            UPDATE orders
            SET status = 'paid', payment_method = ?, paid_at = ?,
              cash_received_cents = ?, change_cents = ?
            WHERE id = ({UNPAID_ORDER})
            """,
            (payment_method, paid_at, cash_received_cents, change_cents, *guard),
        )
    )
    if attempt_id is not None:
        statements.append(
            Statement(
                """
                UPDATE payment_attempts
                SET status = 'succeeded', payment_intent_id = COALESCE(payment_intent_id, ?)
                WHERE id = ? AND order_id = (
                  SELECT id FROM orders WHERE id = ? AND owner_id = ? AND status <> 'pending'
                )
                """,
                (payment_intent_id, attempt_id, order_id, owner_id),
            )
        )
    return statements


def show_system_qr(*, owner_id: str, order_id: str, shown_at: str) -> Statement:
    """Record that the shop's own QR is shown, or change nothing if the guard does not hold."""
    return Statement(
        f"UPDATE orders SET system_qr_shown_at = ? WHERE id = ({UNPAID_ORDER})",
        (shown_at, order_id, owner_id, None),
    )


def cancel(*, owner_id: str, order_id: str) -> list[Statement]:
    """Cancel the order and return its promo use, or change nothing if the guard does not hold."""
    guard = (order_id, owner_id, None)
    return [
        Statement(
            f"""
            UPDATE promo_codes SET used_count = used_count - 1
            WHERE id = (SELECT promo_code_id FROM orders WHERE id = ({UNPAID_ORDER}))
            """,
            guard,
        ),
        Statement(
            f"UPDATE orders SET status = 'cancelled' WHERE id = ({UNPAID_ORDER})",
            guard,
        ),
    ]
