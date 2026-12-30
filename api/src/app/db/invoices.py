from app.db.database import Database, Row, Statement
from app.domain.invoice import InvoiceLine, InvoiceRefund, PublicInvoice


async def find_public(db: Database, token: str) -> PublicInvoice | None:
    """Find an invoice by its token, which is the only access check, so there is no owner ID."""
    invoices, lines, refunds = await db.batch(
        [
            Statement(
                """
                SELECT i.owner_id, i.invoice_no, i.issued_at, i.email_count,
                  w.is_demo AS is_demo_shop, o.shop_name, o.shop_address, o.gst_registered,
                  o.gst_reg_no, o.payment_method,
                  o.subtotal_cents, o.discount_percent, o.discount_cents, o.promo_code,
                  o.promo_cents, o.total_cents, o.gst_rate_bp, o.gst_cents
                FROM invoices i
                JOIN orders o ON o.id = i.order_id
                JOIN owners w ON w.id = i.owner_id
                WHERE i.token = ?
                """,
                (token,),
            ),
            Statement(
                """
                SELECT l.name, l.unit_price_cents, l.qty
                FROM invoices i JOIN order_lines l ON l.order_id = i.order_id
                WHERE i.token = ? ORDER BY l.line_no
                """,
                (token,),
            ),
            Statement(
                """
                SELECT r.created_at, r.amount_cents, r.gst_cents
                FROM invoices i JOIN refunds r ON r.order_id = i.order_id
                WHERE i.token = ? ORDER BY r.refund_no
                """,
                (token,),
            ),
        ]
    )
    if not invoices.rows:
        return None
    row = invoices.rows[0]
    flags: Row = {name: bool(row[name]) for name in ("is_demo_shop", "gst_registered")}
    return PublicInvoice(
        **row | flags,
        lines=tuple(InvoiceLine(**line) for line in lines.rows),
        refunds=tuple(InvoiceRefund(**refund) for refund in refunds.rows),
    )


def select_with_emails_left(*, token: str, max_count: int) -> Statement:
    return Statement(
        "SELECT 1 FROM invoices WHERE token = ? AND email_count < ?", (token, max_count)
    )


def count_email(*, token: str, max_count: int) -> Statement:
    """Count one email before it is sent. Returns the new count, or no row at the limit."""
    return Statement(
        """
        UPDATE invoices SET email_count = email_count + 1
        WHERE token = ? AND email_count < ?
        RETURNING email_count
        """,
        (token, max_count),
    )
