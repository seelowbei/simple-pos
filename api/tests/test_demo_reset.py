import asyncio
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from fake_stripe import READY, FakeStripe, refusal, stripe_settings
from fastapi.testclient import TestClient
from rows import (
    attempt,
    invoice,
    item,
    order,
    order_line,
    promo,
    refund,
    refund_line,
    usage,
)

from app.clients.stripe import Stripe
from app.db import payment_attempts, shop_data
from app.db.database import Database, Param, Row, Statement
from app.domain.times import utc_text
from app.services import demo, demo_seed

DRAWINGS = Path(__file__).parents[2] / "web/public/demo-items"
TABLES = (
    "owners",
    "users",
    "memberships",
    "member_sessions",
    "items",
    "promo_codes",
    "orders",
    "order_lines",
    "payment_attempts",
    "invoices",
    "refunds",
    "refund_lines",
    "usage_counters",
)
CANCEL = "POST payment_intents cancel"


def save(db: Database, *statements: Statement) -> None:
    asyncio.run(db.batch(statements))


def table(db: Database, name: str, where: str = "1", *params: Param) -> list[Row]:
    return asyncio.run(db.fetch_all(Statement(f"SELECT * FROM {name} WHERE {where}", params)))


def reset(db: Database) -> None:
    asyncio.run(demo.reset(db, Stripe(stripe_settings())))


def sale(prefix: str, owner_id: str, **values: Param) -> list[Statement]:
    """One row in every table for a shop, all with IDs that start with the prefix."""

    def name(kind: str) -> str:
        return f"{prefix}-{kind}"

    shop = {"owner_id": owner_id}
    this_order = {"order_id": name("order")}
    return [
        item(id=name("item"), name="Visitor item", **shop),
        promo(id=name("promo"), code="VISITOR", used_count=1, **shop),
        order(
            id=name("order"),
            order_no=9000,
            promo_code_id=name("promo"),
            promo_code="VISITOR",
            **shop,
            **{"status": "paid", "payment_method": "cash"} | values,
        ),
        order_line(id=name("line"), item_id=name("item"), **this_order),
        attempt(id=name("attempt"), status="cancelled", **this_order),
        invoice(id=name("invoice"), token=name("token"), invoice_no=9000, **shop, **this_order),
        refund(id=name("refund"), **shop, **this_order),
        refund_line(id=name("refund-line"), refund_id=name("refund"), order_line_id=name("line")),
    ]


@pytest.fixture
def visitor(open_shop: Callable[..., TestClient], stripe: FakeStripe) -> TestClient:
    return open_shop(id="demo", google_sub=None, next_order_no=40, next_invoice_no=30, **READY)


def seeded(db: Database) -> bool:
    items = {row["name"] for row in table(db, "items", "owner_id = 'demo'")}
    return items == {name for name, *_ in demo_seed.ITEMS}


def test_the_reset_replaces_what_visitors_made(visitor: TestClient, db: Database) -> None:
    save(db, *sale("visitor", "demo"))
    [shop] = table(db, "owners")

    reset(db)

    assert seeded(db)
    for name in TABLES:
        assert "visitor" not in str(table(db, name)).lower()
    [after] = table(db, "owners")
    orders = table(db, "orders", "1 ORDER BY created_at")
    numbers = [row["order_no"] for row in orders]
    assert numbers == list(range(40, 40 + len(demo_seed.ORDERS)))
    invoice_numbers = [row["invoice_no"] for row in table(db, "invoices", "1 ORDER BY issued_at")]
    assert invoice_numbers == list(range(30, 30 + len(invoice_numbers)))
    counters = {"next_order_no": 50, "next_invoice_no": 30 + len(invoice_numbers)}
    assert after == shop | counters
    assert visitor.get("/api/me").status_code == 200


def test_a_repeated_reset_leaves_one_set_of_data(visitor: TestClient, db: Database) -> None:
    reset(db)
    counts = {name: len(table(db, name)) for name in TABLES}

    reset(db)

    assert {name: len(table(db, name)) for name in TABLES} == counts


def test_overlapping_resets_leave_one_set_of_data(visitor: TestClient, db: Database) -> None:
    async def overlap() -> None:
        stripe = Stripe(stripe_settings())
        await asyncio.gather(demo.reset(db, stripe), demo.reset(db, stripe))

    asyncio.run(overlap())

    assert seeded(db)
    assert len(table(db, "items")) == len(demo_seed.ITEMS)
    assert len(table(db, "orders")) == len(demo_seed.ORDERS)


def test_another_shop_is_untouched(
    visitor: TestClient, open_shop: Callable[..., TestClient], db: Database
) -> None:
    open_shop(id="other")
    save(db, *sale("other", "other"), usage())
    save(db, order(id="live", owner_id="other", order_no=2, idempotency_key="2"))
    save(db, attempt(id="live", order_id="live", payment_intent_id="pi_other"))
    before = {name: table(db, name) for name in TABLES}

    reset(db)

    assert seeded(db)
    for name in TABLES:
        kept = [row for row in before[name] if row.get("id") != "demo"]
        after = table(db, name)
        assert all(row in after for row in kept), name


def test_a_shop_that_is_not_the_demo_shop_is_never_deleted(
    open_shop: Callable[..., TestClient], db: Database
) -> None:
    open_shop(id="demo")
    save(db, *sale("real", "demo"))
    before = {name: table(db, name) for name in TABLES}

    save(db, *shop_data.delete_data("demo", is_demo=True))

    assert {name: table(db, name) for name in TABLES} == before


def test_live_payments_are_closed_before_the_reset(
    visitor: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order(owner_id="demo"), attempt(payment_intent_id="pi_1"))
    payment = stripe.add_payment()

    reset(db)

    assert payment["status"] == "canceled"
    assert seeded(db) and table(db, "payment_attempts") == []


def test_a_payment_that_succeeded_does_not_block_the_reset(
    visitor: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order(owner_id="demo"), attempt(payment_intent_id="pi_1"))
    stripe.succeed(stripe.add_payment())

    reset(db)

    assert seeded(db)


def test_an_unresolved_payment_stops_the_reset_until_the_next_night(
    visitor: TestClient, db: Database, stripe: FakeStripe, caplog: Any
) -> None:
    save(db, *sale("visitor", "demo"))
    save(db, order(id="live", owner_id="demo", order_no=2, idempotency_key="2"))
    save(db, attempt(order_id="live", payment_intent_id="pi_1"))
    stripe.add_payment(metadata={"attempt_id": "attempt", "order_id": "live"})
    stripe.answers[CANCEL] = refusal(500, "server")
    before = {name: table(db, name) for name in TABLES}

    reset(db)

    assert {name: table(db, name) for name in TABLES} == before
    assert "was not reset" in caplog.text

    stripe.answers = {}
    reset(db)
    assert seeded(db)


def test_a_payment_started_during_the_reset_stops_it(
    visitor: TestClient, db: Database, monkeypatch: pytest.MonkeyPatch
) -> None:
    save(db, order(owner_id="demo"), attempt(payment_intent_id="pi_1"))

    async def none_yet(*args: Any, **values: Any) -> list:
        return []

    monkeypatch.setattr(payment_attempts, "list_live", none_yet)

    reset(db)

    assert [row["id"] for row in table(db, "orders")] == ["order"]
    assert table(db, "items") == []


def test_too_many_live_payments_wait_for_another_night(
    visitor: TestClient, db: Database, stripe: FakeStripe
) -> None:
    for n in range(demo.ATTEMPTS_PER_RESET + 1):
        save(db, order(id=f"o{n}", owner_id="demo", order_no=n + 1, idempotency_key=str(n)))
        save(db, attempt(id=f"a{n}", order_id=f"o{n}", payment_intent_id=f"pi_{n + 1}"))
        stripe.add_payment()

    reset(db)
    assert len(stripe.calls) == demo.ATTEMPTS_PER_RESET
    assert not seeded(db)

    reset(db)
    assert seeded(db)


def test_the_seed_data_is_consistent(visitor: TestClient, db: Database) -> None:
    reset(db)

    now = utc_text(datetime.now(UTC))
    for saved in table(db, "orders"):
        found = visitor.get(f"/api/orders/{saved['id']}").json()
        lines = found["lines"]
        assert sum(line["net_cents"] for line in lines) == found["totals"]["total_cents"]
        assert saved["created_at"] < (saved["paid_at"] or now) <= now
        assert (found["invoice"] is None) == (found["status"] == "cancelled")
        if found["payment_method"] == "cash":
            total = found["totals"]["total_cents"]
            assert found["change_cents"] == found["cash_received_cents"] - total >= 0
        assert found["refunded_cents"] == sum(r["amount_cents"] for r in found["refunds"])
    for code in table(db, "promo_codes"):
        used = table(db, "orders", "promo_code_id = ? AND status = 'paid'", code["id"])
        assert code["used_count"] == len(used)
    refunded = {
        row["refunded_cents"] == row["total_cents"]
        for row in table(db, "refunds r JOIN orders o ON o.id = r.order_id")
    }
    assert refunded == {True, False}


def test_every_seeded_drawing_exists(visitor: TestClient, db: Database) -> None:
    reset(db)

    urls = {found["image_url"] for found in visitor.get("/api/items").json()} - {None}

    assert urls == {f"/demo-items/{path.name}" for path in DRAWINGS.iterdir()}
