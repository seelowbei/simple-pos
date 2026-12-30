from app.db.database import ConstraintError, Statement

# The second value must match the shop's `is_demo`, so neither delete can reach the other's data.
OF_SHOP = "owner_id = (SELECT id FROM owners WHERE id = ? AND is_demo = ?)"
ORDERS = f"SELECT id FROM orders WHERE {OF_SHOP}"
REFUNDS = f"SELECT id FROM refunds WHERE {OF_SHOP}"


def delete_data(owner_id: str, *, is_demo: bool) -> list[Statement]:
    """Delete everything the shop sold and sells. The only rows returned are its items' images.

    Live Stripe attempts are left, so an order that still has one breaks a constraint and nothing
    is deleted.
    """
    deletes = [
        f"DELETE FROM refund_lines WHERE refund_id IN ({REFUNDS})",
        f"DELETE FROM refunds WHERE {OF_SHOP}",
        f"DELETE FROM invoices WHERE {OF_SHOP}",
        f"""
        DELETE FROM payment_attempts
        WHERE order_id IN ({ORDERS}) AND status NOT IN ('creating', 'open', 'failed')
        """,
        f"DELETE FROM order_lines WHERE order_id IN ({ORDERS})",
        f"DELETE FROM orders WHERE {OF_SHOP}",
        f"DELETE FROM promo_codes WHERE {OF_SHOP}",
        f"DELETE FROM items WHERE {OF_SHOP} RETURNING image_id",
    ]
    return [Statement(sql, (owner_id, int(is_demo))) for sql in deletes]


def delete_shop(owner_id: str) -> list[Statement]:
    """Delete a shop and its data. For the demo shop, this changes nothing.

    Foreign keys remove its memberships and invitations, but not rows in the old `sessions`.
    """
    return [
        *delete_data(owner_id, is_demo=False),
        Statement(f"DELETE FROM sessions WHERE {OF_SHOP}", (owner_id, 0)),
        Statement("DELETE FROM owners WHERE id = ? AND is_demo = 0", (owner_id,)),
    ]


def has_live_attempt(error: ConstraintError) -> bool:
    return error.kind == "FOREIGN KEY"
