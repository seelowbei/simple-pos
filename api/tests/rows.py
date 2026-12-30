"""Insert statements for test data. Pass a column to replace its default."""

from app.db.database import Param, Statement

NOW = "2026-01-01T00:00:00Z"


def insert(table: str, defaults: dict[str, Param], values: dict[str, Param]) -> Statement:
    row = defaults | values
    marks = ", ".join("?" * len(row))
    return Statement(f"INSERT INTO {table} ({', '.join(row)}) VALUES ({marks})", (*row.values(),))


def owner(**values: Param) -> Statement:
    defaults = {"id": "owner", "google_sub": "sub", "shop_name": "Kopi Shop", "created_at": NOW}
    return insert("owners", defaults, values)


def user(**values: Param) -> Statement:
    defaults = {
        "id": "user-owner",
        "google_sub": "sub",
        "email": "owner@example.test",
        "legal_accepted_at": NOW,
        "created_at": NOW,
    }
    return insert("users", defaults, values)


def membership(**values: Param) -> Statement:
    defaults = {"shop_id": "owner", "user_id": "user-owner", "role": "owner", "joined_at": NOW}
    return insert("memberships", defaults, values)


def invitation(**values: Param) -> Statement:
    defaults = {
        "id": "invitation",
        "shop_id": "owner",
        "email": "helper@example.test",
        "created_at": NOW,
        "sent_at": NOW,
        "expires_at": "2099-01-01T00:00:00Z",
    }
    return insert("invitations", defaults, values)


def session(**values: Param) -> Statement:
    defaults = {
        "id_hash": "hash",
        "user_id": "user-owner",
        "shop_id": "owner",
        "expires_at": "2099-01-01T00:00:00Z",
    }
    return insert("member_sessions", defaults, values)


def item(**values: Param) -> Statement:
    defaults = {"id": "item", "owner_id": "owner", "name": "Kopi O", "price_cents": 150}
    return insert("items", defaults, values)


def promo(**values: Param) -> Statement:
    defaults = {"id": "promo", "owner_id": "owner", "code": "SAVE5", "type": "fixed", "value": 500}
    return insert("promo_codes", defaults, values)


def order(**values: Param) -> Statement:
    defaults = {
        "id": "order",
        "owner_id": "owner",
        "order_no": 1,
        "idempotency_key": "one",
        "request_hash": "hash",
        "subtotal_cents": 1000,
        "total_cents": 1000,
        "shop_name": "Kopi Shop",
        "gst_registered": 0,
        "created_at": NOW,
    }
    return insert("orders", defaults, values)


def order_line(**values: Param) -> Statement:
    defaults = {
        "id": "line",
        "order_id": "order",
        "line_no": 1,
        "item_id": "item",
        "name": "Kopi O",
        "unit_price_cents": 500,
        "qty": 2,
        "net_cents": 1000,
    }
    return insert("order_lines", defaults, values)


def attempt(**values: Param) -> Statement:
    defaults = {
        "id": "attempt",
        "order_id": "order",
        "stripe_account_id": "acct_fake",
        "amount_cents": 1000,
        "status": "open",
        "created_at": NOW,
    }
    return insert("payment_attempts", defaults, values)


def invoice(**values: Param) -> Statement:
    defaults = {
        "id": "invoice",
        "owner_id": "owner",
        "order_id": "order",
        "invoice_no": 1,
        "token": "one",
        "issued_at": NOW,
    }
    return insert("invoices", defaults, values)


def refund(**values: Param) -> Statement:
    defaults = {
        "id": "refund",
        "owner_id": "owner",
        "order_id": "order",
        "refund_no": 1,
        "idempotency_key": "one",
        "request_hash": "hash",
        "amount_cents": 500,
        "gst_cents": 0,
        "reason": "Wrong item",
        "created_at": NOW,
    }
    return insert("refunds", defaults, values)


def refund_line(**values: Param) -> Statement:
    defaults = {
        "id": "refund-line",
        "refund_id": "refund",
        "order_line_id": "line",
        "qty": 1,
        "amount_cents": 500,
    }
    return insert("refund_lines", defaults, values)


def usage(**values: Param) -> Statement:
    defaults = {"key": "demo-orders", "day": "2026-01-01", "count": 1, "max_count": 500}
    return insert("usage_counters", defaults, values)
