from app.db.database import Database, Statement
from app.domain.report import ItemSales, MethodTotals, PromoSales, RefundTotals, SalesFigures

PAID_ORDERS = "o.owner_id = ? AND o.status = 'paid' AND o.paid_at BETWEEN ? AND ?"
REFUNDS = "r.owner_id = ? AND r.created_at BETWEEN ? AND ?"


async def sales_figures(
    db: Database, *, owner_id: str, first_second: str, last_second: str
) -> SalesFigures:
    """Add up the sales paid and refunds given between two UTC times, both inclusive."""
    period = (owner_id, first_second, last_second)
    methods, refunds, days, items, promos = await db.batch(
        [
            Statement(
                f"""
                SELECT o.payment_method AS method, SUM(o.subtotal_cents) AS subtotal_cents,
                  SUM(o.discount_cents + o.promo_cents) AS discounts_cents,
                  SUM(o.total_cents) AS total_cents, SUM(o.gst_cents) AS gst_cents
                FROM orders o WHERE {PAID_ORDERS}
                GROUP BY o.payment_method ORDER BY total_cents DESC, method
                """,
                period,
            ),
            Statement(
                f"""
                SELECT COALESCE(SUM(r.amount_cents), 0) AS amount_cents,
                  COALESCE(SUM(r.gst_cents), 0) AS gst_cents
                FROM refunds r WHERE {REFUNDS}
                """,
                period,
            ),
            Statement(
                f"""
                SELECT date(at, '+8 hours') AS day, SUM(cents) AS net_cents
                FROM (
                  SELECT o.paid_at AS at, o.total_cents AS cents
                  FROM orders o WHERE {PAID_ORDERS}
                  UNION ALL
                  SELECT r.created_at, -r.amount_cents FROM refunds r WHERE {REFUNDS}
                )
                GROUP BY day
                """,
                period * 2,
            ),
            Statement(
                f"""
                SELECT i.id AS item_id, i.name, sold.qty, sold.net_sales_cents
                FROM (
                  SELECT item_id, SUM(qty) AS qty, SUM(cents) AS net_sales_cents
                  FROM (
                    SELECT l.item_id, l.qty, l.net_cents AS cents
                    FROM orders o JOIN order_lines l ON l.order_id = o.id
                    WHERE {PAID_ORDERS}
                    UNION ALL
                    SELECT l.item_id, -rl.qty, -rl.amount_cents
                    FROM refunds r
                    JOIN refund_lines rl ON rl.refund_id = r.id
                    JOIN order_lines l ON l.id = rl.order_line_id
                    WHERE {REFUNDS}
                  )
                  GROUP BY item_id
                ) sold
                JOIN items i ON i.id = sold.item_id
                WHERE sold.qty <> 0 OR sold.net_sales_cents <> 0
                ORDER BY sold.net_sales_cents DESC, sold.qty DESC, i.name, i.id
                """,
                period * 2,
            ),
            Statement(
                f"""
                SELECT o.promo_code AS code, COUNT(*) AS order_count,
                  SUM(o.promo_cents) AS discount_cents
                FROM orders o WHERE {PAID_ORDERS} AND o.promo_code IS NOT NULL
                GROUP BY o.promo_code ORDER BY discount_cents DESC, code
                """,
                period,
            ),
        ]
    )
    return SalesFigures(
        methods=[MethodTotals(**row) for row in methods.rows],
        refunds=RefundTotals(**refunds.rows[0]),
        net_by_day={row["day"]: row["net_cents"] for row in days.rows},
        items=[ItemSales(**row) for row in items.rows],
        promos=[PromoSales(**row) for row in promos.rows],
    )
