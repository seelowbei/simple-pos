from app.db.database import ConstraintError, Statement

OF_DEMO_SHOP = "owner_id = (SELECT id FROM owners WHERE id = ? AND is_demo = 1)"
ORDERS = f"SELECT id FROM orders WHERE {OF_DEMO_SHOP}"
REFUNDS = f"SELECT id FROM refunds WHERE {OF_DEMO_SHOP}"


def delete_data(owner_id: str) -> list[Statement]:
    """Delete everything the demo shop sold and sells. For any other shop, this changes nothing.

    Live Stripe attempts are left, so an order that still has one breaks a constraint and nothing
    is deleted.
    """
    deletes = [
        f"DELETE FROM refund_lines WHERE refund_id IN ({REFUNDS})",
        f"DELETE FROM refunds WHERE {OF_DEMO_SHOP}",
        f"DELETE FROM invoices WHERE {OF_DEMO_SHOP}",
        f"""
        DELETE FROM payment_attempts
        WHERE order_id IN ({ORDERS}) AND status NOT IN ('creating', 'open', 'failed')
        """,
        f"DELETE FROM order_lines WHERE order_id IN ({ORDERS})",
        f"DELETE FROM orders WHERE {OF_DEMO_SHOP}",
        f"DELETE FROM promo_codes WHERE {OF_DEMO_SHOP}",
        f"DELETE FROM items WHERE {OF_DEMO_SHOP}",
    ]
    return [Statement(sql, (owner_id,)) for sql in deletes]


def has_live_attempt(error: ConstraintError) -> bool:
    return error.kind == "FOREIGN KEY"
