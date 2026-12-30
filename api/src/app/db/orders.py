import json
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass

from app.db.database import ConstraintError, Database, Param, Result, Row, Statement
from app.domain.order import (
    Invoice,
    Order,
    OrderLine,
    OrderSummary,
    PaymentWarning,
    SavedRefund,
    SavedRefundLine,
    StripeAttempt,
)
from app.domain.pricing import PricedCart
from app.domain.promo import PromoCode
from app.domain.shop_settings import ShopSettings


@dataclass(frozen=True, slots=True)
class OrderFilter:
    """Times are UTC text, both inclusive. `number` is part of an order or invoice number."""

    created_from: str | None = None
    created_to: str | None = None
    number: str | None = None


@dataclass(frozen=True, slots=True)
class NewLine:
    id: str
    line_no: int
    item_id: str
    name: str
    unit_price_cents: int
    qty: int
    net_cents: int


def insert(
    *,
    order_id: str,
    owner_id: str,
    idempotency_key: str,
    request_hash: str,
    shop: ShopSettings,
    promo: PromoCode | None,
    discount_percent: int,
    cart: PricedCart,
    lines: Sequence[NewLine],
    sold_by_user_id: str | None,
    created_at: str,
) -> list[Statement]:
    """Take the next order number, then save the order with the shop's details and its lines.

    A promo code that is no longer active breaks a constraint. Claim its use in the same batch.
    """
    values: dict[str, Param] = {
        "id": order_id,
        "idempotency_key": idempotency_key,
        "request_hash": request_hash,
        "subtotal_cents": cart.subtotal_cents,
        "discount_percent": discount_percent,
        "discount_cents": cart.discount_cents,
        "promo_code": promo.code if promo else None,
        "promo_cents": cart.promo_cents,
        "total_cents": cart.total_cents,
        "shop_name": shop.shop_name,
        "shop_address": shop.shop_address,
        "gst_registered": int(shop.gst_registered),
        "gst_reg_no": shop.gst_reg_no if shop.gst_registered else None,
        "gst_rate_bp": shop.gst_rate_bp if shop.gst_registered else None,
        "gst_cents": cart.gst_cents,
        "sold_by_user_id": sold_by_user_id,
        "created_at": created_at,
    }
    rows = [
        [line.id, line.line_no, line.item_id, line.name]
        + [line.unit_price_cents, line.qty, line.net_cents]
        for line in lines
    ]
    return [
        Statement("UPDATE owners SET next_order_no = next_order_no + 1 WHERE id = ?", (owner_id,)),
        Statement(
            f"""
            INSERT INTO orders (owner_id, order_no, promo_code_id, {", ".join(values)})
            SELECT w.id, w.next_order_no - 1,
              (
                SELECT p.id FROM promo_codes p
                WHERE p.id = ? AND p.owner_id = w.id AND p.active = 1
              ),
              {", ".join("?" * len(values))}
            FROM owners w WHERE w.id = ?
            """,
            (promo.id if promo else None, *values.values(), owner_id),
        ),
        # One JSON parameter, because 50 lines need more than D1's 100 parameters.
        Statement(
            """
            INSERT INTO order_lines
              (id, order_id, line_no, item_id, name, unit_price_cents, qty, net_cents)
            SELECT value ->> 0, ?, value ->> 1, value ->> 2, value ->> 3, value ->> 4, value ->> 5,
              value ->> 6
            FROM json_each(?)
            """,
            (order_id, json.dumps(rows)),
        ),
    ]


def is_promo_missing(error: ConstraintError) -> bool:
    return error.kind == "CHECK" and "promo_code_id IS NULL" in error.detail


async def find_by_key(db: Database, *, owner_id: str, idempotency_key: str) -> Row | None:
    """Return the `id` and `request_hash` of the order made with this key."""
    return await db.fetch_one(
        Statement(
            "SELECT id, request_hash FROM orders WHERE owner_id = ? AND idempotency_key = ?",
            (owner_id, idempotency_key),
        )
    )


async def pick_unpaid(db: Database, *, created_to: str, limit: int) -> list[tuple[str, str]]:
    """Return the owner and order IDs of old unpaid orders of any shop, for the scheduled job.

    The pick is random, so orders that keep failing cannot hold back the others.
    """
    rows = await db.fetch_all(
        Statement(
            """
            SELECT owner_id, id FROM orders WHERE status = 'pending' AND created_at <= ?
            ORDER BY random() LIMIT ?
            """,
            (created_to, limit),
        )
    )
    return [(row["owner_id"], row["id"]) for row in rows]


def select(*, owner_id: str, order_id: str) -> list[Statement]:
    """Pass the results of these statements to `to_order`, in the same order."""
    this_order = (order_id, owner_id)
    return [
        Statement(
            """
            SELECT o.id, o.order_no, o.status, o.payment_method, o.subtotal_cents,
              o.discount_percent, o.discount_cents, o.promo_code, o.promo_cents, o.total_cents,
              o.gst_rate_bp, o.gst_cents, o.refunded_cents, o.refunded_gst_cents,
              o.cash_received_cents, o.change_cents, o.system_qr_shown_at, o.created_at, o.paid_at,
              u.email AS sold_by
            FROM orders o LEFT JOIN users u ON u.id = o.sold_by_user_id
            WHERE o.id = ? AND o.owner_id = ?
            """,
            this_order,
        ),
        Statement(
            """
            SELECT l.id, l.item_id, l.name, l.unit_price_cents, l.qty, l.net_cents, l.refunded_qty
            FROM orders o JOIN order_lines l ON l.order_id = o.id
            WHERE o.id = ? AND o.owner_id = ? ORDER BY l.line_no
            """,
            this_order,
        ),
        Statement(
            """
            SELECT i.invoice_no, i.token, i.issued_at
            FROM orders o JOIN invoices i ON i.order_id = o.id
            WHERE o.id = ? AND o.owner_id = ?
            """,
            this_order,
        ),
        Statement(
            """
            SELECT r.id, r.refund_no, r.amount_cents, r.gst_cents, r.reason, r.created_at
            FROM orders o JOIN refunds r ON r.order_id = o.id
            WHERE o.id = ? AND o.owner_id = ? ORDER BY r.refund_no
            """,
            this_order,
        ),
        Statement(
            """
            SELECT rl.refund_id, rl.order_line_id, l.name, rl.qty, rl.amount_cents
            FROM orders o
            JOIN refunds r ON r.order_id = o.id
            JOIN refund_lines rl ON rl.refund_id = r.id
            JOIN order_lines l ON l.id = rl.order_line_id
            WHERE o.id = ? AND o.owner_id = ? ORDER BY r.refund_no, l.line_no
            """,
            this_order,
        ),
        Statement(
            """
            SELECT a.status, a.created_at
            FROM orders o JOIN payment_attempts a ON a.order_id = o.id
            WHERE o.id = ? AND o.owner_id = ? ORDER BY a.created_at DESC, a.rowid DESC LIMIT 1
            """,
            this_order,
        ),
        _select_warnings("o.id = ? AND o.owner_id = ?", this_order),
    ]


def to_order(results: Sequence[Result]) -> Order | None:
    orders, lines, invoices, refunds, refund_lines, attempts, warnings = (
        result.rows for result in results
    )
    if not orders:
        return None
    lines_by_refund = defaultdict[str, list[SavedRefundLine]](list)
    for row in refund_lines:
        refund_id = row.pop("refund_id")
        lines_by_refund[refund_id].append(SavedRefundLine(**row))
    return Order(
        **orders[0],
        lines=tuple(OrderLine(**row) for row in lines),
        invoice=Invoice(**invoices[0]) if invoices else None,
        refunds=tuple(
            SavedRefund(**row, lines=tuple(lines_by_refund[row["id"]])) for row in refunds
        ),
        stripe_attempt=StripeAttempt(**attempts[0]) if attempts else None,
        payment_warnings=tuple(PaymentWarning(**row) for row in warnings),
    )


async def list_page(
    db: Database,
    *,
    owner_id: str,
    matching: OrderFilter,
    before: tuple[str, int] | None,
    limit: int,
) -> tuple[list[OrderSummary], list[PaymentWarning]]:
    """Return orders older than `before`, and the warnings of every order that matches.

    `before` is the `created_at` and `order_no` of the last order already listed.
    """
    where, params = _conditions(owner_id, matching)
    page_where, page_params = where, params
    if before:
        page_where += " AND (o.created_at, o.order_no) < (?, ?)"
        page_params += before
    summaries, warnings = await db.batch(
        [
            Statement(
                f"""
                SELECT o.id, o.order_no, i.invoice_no, o.status, o.payment_method, o.total_cents,
                  o.refunded_cents, o.created_at, o.paid_at, u.email AS sold_by
                FROM orders o
                LEFT JOIN invoices i ON i.order_id = o.id
                LEFT JOIN users u ON u.id = o.sold_by_user_id
                WHERE {page_where} ORDER BY o.created_at DESC, o.order_no DESC LIMIT ?
                """,
                (*page_params, limit),
            ),
            _select_warnings(where, params),
        ]
    )
    return (
        [OrderSummary(**row) for row in summaries.rows],
        [PaymentWarning(**row) for row in warnings.rows],
    )


def _conditions(owner_id: str, matching: OrderFilter) -> tuple[str, tuple[Param, ...]]:
    conditions: list[str] = ["o.owner_id = ?"]
    params: list[Param] = [owner_id]
    if matching.created_from is not None:
        conditions.append("o.created_at >= ?")
        params.append(matching.created_from)
    if matching.created_to is not None:
        conditions.append("o.created_at <= ?")
        params.append(matching.created_to)
    if matching.number is not None:
        conditions.append(
            """(
              instr(printf('ORD-%06d', o.order_no), ?) > 0
              OR (i.id IS NOT NULL AND instr(printf('INV-%06d', i.invoice_no), ?) > 0)
            )"""
        )
        params += [matching.number, matching.number]
    return " AND ".join(conditions), tuple(params)


def _select_warnings(where: str, params: tuple[Param, ...]) -> Statement:
    return Statement(
        f"""
        SELECT o.id AS order_id, o.order_no, o.status AS order_status, a.amount_cents,
          CASE a.status WHEN 'succeeded' THEN 'late_payment' ELSE 'access_lost' END AS reason
        FROM payment_attempts a
        JOIN orders o ON o.id = a.order_id
        LEFT JOIN invoices i ON i.order_id = o.id
        WHERE (
            (a.status = 'cancelled' AND a.access_lost = 1)
            OR (
              a.status = 'succeeded' AND (
                o.status = 'cancelled'
                OR (o.status = 'paid' AND o.payment_method <> 'paynow_stripe')
              )
            )
          )
          AND {where}
        ORDER BY o.created_at DESC, o.order_no DESC, a.rowid DESC
        """,
        params,
    )
