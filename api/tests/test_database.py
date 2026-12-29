import asyncio
from collections.abc import Sequence
from types import SimpleNamespace
from typing import Any

import pytest
from fake_d1 import FakeD1
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.db.database import ConstraintError, Database, Param, Result, Row, Statement
from app.dependencies import Db

NOW = "2026-01-01T00:00:00Z"


def insert(table: str, defaults: dict[str, Param], values: dict[str, Param]) -> Statement:
    row = defaults | values
    marks = ", ".join("?" * len(row))
    return Statement(f"INSERT INTO {table} ({', '.join(row)}) VALUES ({marks})", (*row.values(),))


def owner(**values: Param) -> Statement:
    defaults = {"id": "owner", "google_sub": "sub", "shop_name": "Kopi Shop", "created_at": NOW}
    return insert("owners", defaults, values)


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


SHOP = [owner(), item(), promo()]
SALE = [*SHOP, order(), order_line(), attempt(), invoice(), refund(), refund_line(), usage()]


def save(db: Database, *statements: Statement) -> list[Result]:
    return asyncio.run(db.batch(statements))


def read(db: Database, sql: str, *params: Param) -> Row | None:
    return asyncio.run(db.fetch_one(Statement(sql, params)))


def test_a_complete_sale_is_accepted(db: Database) -> None:
    results = save(db, *SALE)

    assert [result.changes for result in results] == [1] * len(SALE)


@pytest.mark.parametrize(
    ("existing", "statement", "kind", "detail"),
    [
        ([], owner(shop_name=None), "NOT NULL", "owners.shop_name"),
        ([], owner(google_sub=None), "CHECK", "is_demo = 1 OR google_sub IS NOT NULL"),
        ([], owner(gst_registered=1, gst_reg_no="M1"), "CHECK", "shop_address IS NOT NULL"),
        ([], owner(gst_rate_bp=10001), "CHECK", "gst_rate_bp BETWEEN"),
        ([], owner(max_discount_percent=101), "CHECK", "max_discount_percent BETWEEN"),
        ([], owner(stripe_status="other"), "CHECK", "stripe_status IN"),
        ([], owner(paynow_type="email"), "CHECK", "paynow_type IN"),
        (SHOP, owner(id="two"), "UNIQUE", "owners.google_sub"),
        (SHOP, item(id="two", price_cents=0), "CHECK", "price_cents BETWEEN"),
        (SHOP, item(id="two", price_cents=100001), "CHECK", "price_cents BETWEEN"),
        (SHOP, item(id="two", owner_id="missing"), "FOREIGN KEY", ""),
        (SHOP, promo(id="two"), "UNIQUE", "promo_codes.code"),
        (SHOP, promo(id="two", code="B", type="percent", value=101), "CHECK", "value <= 100"),
        (SHOP, promo(id="two", code="B", max_uses=0), "CHECK", "max_uses > 0"),
        (SHOP, order(status="refunded"), "CHECK", "status IN"),
        (SHOP, order(payment_method="card"), "CHECK", "payment_method IN"),
        (SHOP, order(subtotal_cents=50001, total_cents=50001), "CHECK", "total_cents BETWEEN"),
        (SHOP, order(discount_cents=1), "CHECK", "total_cents = subtotal_cents"),
        (SHOP, order(promo_code="GONE"), "CHECK", "(promo_code IS NULL)"),
        (SHOP, order(refunded_cents=1001), "CHECK", "refunded_cents BETWEEN"),
        (SHOP, order(refunded_gst_cents=1), "CHECK", "refunded_gst_cents BETWEEN"),
        (SALE, order(id="two", idempotency_key="two"), "UNIQUE", "orders.order_no"),
        (SALE, order(id="two", order_no=2), "UNIQUE", "orders.idempotency_key"),
        (SALE, order_line(id="two"), "UNIQUE", "order_lines.line_no"),
        (SALE, order_line(id="two", line_no=2, qty=0), "CHECK", "qty BETWEEN"),
        (SALE, order_line(id="two", line_no=2, qty=1000), "CHECK", "qty BETWEEN"),
        (SALE, order_line(id="two", line_no=2, refunded_qty=3), "CHECK", "refunded_qty BETWEEN"),
        (SALE, attempt(id="two", status="creating"), "UNIQUE", "payment_attempts.order_id"),
        (SALE, attempt(id="two", status="failed"), "UNIQUE", "payment_attempts.order_id"),
        (SALE, invoice(id="two", invoice_no=2, token="two"), "UNIQUE", "invoices.order_id"),
        (SALE, refund(id="two", idempotency_key="two"), "UNIQUE", "refunds.refund_no"),
        (SALE, refund(id="two", refund_no=2), "UNIQUE", "refunds.idempotency_key"),
        (SALE, refund_line(id="two", qty=0), "CHECK", "qty > 0"),
        (SALE, usage(), "UNIQUE", "usage_counters.day"),
        (SALE, usage(day="2026-01-02", count=501), "CHECK", "count <= max_count"),
        (SALE, Statement("UPDATE invoices SET email_count = 4"), "CHECK", "email_count <= 3"),
        (SALE, Statement("DELETE FROM orders"), "FOREIGN KEY", ""),
    ],
)
def test_constraints(
    db: Database, existing: Sequence[Statement], statement: Statement, kind: str, detail: str
) -> None:
    if existing:
        save(db, *existing)

    with pytest.raises(ConstraintError) as error:
        save(db, statement)

    assert error.value.kind == kind
    assert detail in error.value.detail
    assert bool(error.value.detail) == bool(detail)


def test_the_demo_shop_needs_no_google_account(db: Database) -> None:
    save(db, owner(google_sub=None, is_demo=1))


def test_a_total_of_500_dollars_is_accepted(db: Database) -> None:
    save(db, *SHOP, order(subtotal_cents=50000, total_cents=50000))


def test_a_closed_attempt_allows_a_new_one(db: Database) -> None:
    save(db, *SALE)

    save(
        db,
        Statement("UPDATE payment_attempts SET status = 'cancelled'"),
        attempt(id="two", status="creating"),
    )


def test_a_failed_check_rolls_back_the_whole_batch(db: Database) -> None:
    save(db, owner(), promo(max_uses=1, used_count=1))

    with pytest.raises(ConstraintError):
        save(
            db,
            Statement("UPDATE owners SET next_order_no = next_order_no + 1"),
            Statement("UPDATE promo_codes SET used_count = used_count + 1"),
        )

    assert read(db, "SELECT next_order_no, used_count FROM owners, promo_codes") == {
        "next_order_no": 1,
        "used_count": 1,
    }


def test_an_update_that_matches_no_rows_does_not_roll_back(db: Database) -> None:
    save(db, owner())

    results = save(
        db,
        Statement("UPDATE owners SET next_order_no = 2"),
        Statement("UPDATE promo_codes SET used_count = 1 WHERE id = ?", ("missing",)),
    )

    assert [result.changes for result in results] == [1, 0]
    assert read(db, "SELECT next_order_no FROM owners") == {"next_order_no": 2}


def test_a_batch_can_read_its_own_writes(db: Database) -> None:
    results = save(db, owner(), Statement("SELECT shop_name, email FROM owners"))

    assert results[1] == Result([{"shop_name": "Kopi Shop", "email": None}], 0)


def test_reads(db: Database) -> None:
    save(db, owner(), item(), item(id="two", price_cents=200))
    prices = Statement("SELECT price_cents FROM items WHERE owner_id = ? ORDER BY id", ("owner",))

    assert asyncio.run(db.fetch_all(prices)) == [{"price_cents": 150}, {"price_cents": 200}]
    assert read(db, "SELECT id FROM items WHERE id = ?2 AND owner_id = ?1", "owner", "two") == {
        "id": "two"
    }
    assert read(db, "SELECT id FROM items WHERE id = ?", "missing") is None


def test_integers_are_bound_as_real_like_d1(db: Database) -> None:
    assert read(db, "SELECT typeof(?) AS type, ? AS value", 5, 5) == {"type": "real", "value": 5}


@pytest.mark.parametrize(
    "statement",
    [Statement("SELEC 1"), Statement(f"SELECT {', '.join('?' * 101)}", (1,) * 101)],
)
def test_other_database_errors_are_not_constraint_errors(
    db: Database, statement: Statement
) -> None:
    with pytest.raises(Exception, match="D1_ERROR") as error:
        save(db, statement)

    assert not isinstance(error.value, ConstraintError)


@pytest.fixture
def owner_count_route(app: FastAPI) -> None:
    @app.get("/api/test/owners")
    async def count_owners(db: Db) -> dict[str, Any]:
        return await db.fetch_one(Statement("SELECT count(*) AS owners FROM owners"))


@pytest.mark.usefixtures("owner_count_route")
def test_routes_use_the_test_database(client: TestClient, db: Database) -> None:
    save(db, owner())

    assert client.get("/api/test/owners").json() == {"owners": 1}


@pytest.mark.usefixtures("owner_count_route")
def test_the_database_comes_from_the_worker_environment(app: FastAPI) -> None:
    app.dependency_overrides.clear()
    d1 = FakeD1()

    async def with_env(scope, receive, send):
        await app({**scope, "env": SimpleNamespace(DB=d1)}, receive, send)

    response = TestClient(with_env).get("/api/test/owners")
    d1.close()

    assert response.json() == {"owners": 0}
