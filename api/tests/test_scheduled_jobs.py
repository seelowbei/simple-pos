import asyncio
import json
import re
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fake_stripe import ACCOUNT, READY, FakeStripe, refusal, reply, stripe_settings
from fastapi.testclient import TestClient
from rows import attempt, invitation, order, owner, promo, session, usage

from app.clients import http
from app.clients.stripe import Stripe
from app.db.database import Database, Param, Statement
from app.domain.times import singapore_day, utc_text
from app.services import scheduled_jobs, unpaid_orders
from app.services.scheduled_jobs import EVERY_10_MINUTES, NIGHTLY

DEMO_ACCOUNT = "acct_demo"
CANCEL = "POST payment_intents cancel"


def ago(**values: float) -> str:
    return utc_text(datetime.now(UTC) - timedelta(**values))


def save(db: Database, *statements: Statement) -> None:
    asyncio.run(db.batch(statements))


def rows(db: Database, sql: str, *params: Param) -> list[tuple]:
    return [tuple(row.values()) for row in asyncio.run(db.fetch_all(Statement(sql, params)))]


def run(db: Database, cron: str = EVERY_10_MINUTES, **settings: Any) -> None:
    values = {"demo_stripe_account_id": DEMO_ACCOUNT} | settings
    asyncio.run(scheduled_jobs.run(cron, db, Stripe(stripe_settings(**values))))


def statuses(db: Database) -> dict[str, str]:
    return dict(rows(db, "SELECT id, status FROM orders"))


def attempts(db: Database) -> list[tuple]:
    return rows(db, "SELECT status, access_lost FROM payment_attempts ORDER BY rowid")


@pytest.fixture
def shop(open_shop: Callable[..., TestClient], stripe: FakeStripe) -> TestClient:
    stripe.add_account(DEMO_ACCOUNT)
    return open_shop(**READY)


def test_the_crons_in_the_worker_config_have_jobs() -> None:
    text = (Path(__file__).parents[1] / "wrangler.jsonc").read_text()
    config = json.loads(re.sub(r"^\s*//.*$", "", text, flags=re.MULTILINE))

    assert "triggers" not in config
    for environment in ("staging", "production"):
        assert config["env"][environment]["triggers"]["crons"] == [EVERY_10_MINUTES, NIGHTLY]


def test_an_unknown_schedule_is_logged(shop: TestClient, db: Database, caplog: Any) -> None:
    save(db, order())

    run(db, "* * * * *")

    assert "No job has the schedule" in caplog.text
    assert statuses(db) == {"order": "pending"}


def test_only_unpaid_orders_over_an_hour_old_are_cancelled(shop: TestClient, db: Database) -> None:
    save(
        db,
        order(id="old", created_at=ago(minutes=61)),
        order(id="new", order_no=2, idempotency_key="2", created_at=ago(minutes=59)),
        order(id="paid", order_no=3, idempotency_key="3", status="paid"),
    )

    run(db)

    assert statuses(db) == {"old": "cancelled", "new": "pending", "paid": "paid"}


def test_a_promo_use_is_returned_once(shop: TestClient, db: Database) -> None:
    save(db, promo(used_count=5), order(promo_code_id="promo", promo_code="SAVE5"))

    run(db)
    run(db)

    assert statuses(db) == {"order": "cancelled"}
    assert rows(db, "SELECT used_count FROM promo_codes") == [(4,)]


def test_overlapping_runs_cancel_once(
    shop: TestClient, db: Database, stripe: FakeStripe, monkeypatch: pytest.MonkeyPatch
) -> None:
    save(db, promo(used_count=5), order(promo_code_id="promo", promo_code="SAVE5"))
    save(db, attempt(payment_intent_id="pi_1"))
    payment = stripe.add_payment()

    async def overlap() -> None:
        client = Stripe(stripe_settings())
        await asyncio.gather(*[unpaid_orders.cancel_old(db, client) for _ in range(3)])

    # Every run reads the order before any of them closes it.
    send, waiting, all_waiting = stripe.send, [], asyncio.Event()

    async def slow_send(*args: Any, **values: Any) -> Any:
        waiting.append(args)
        if len(waiting) == 3:
            all_waiting.set()
        await all_waiting.wait()
        return await send(*args, **values)

    monkeypatch.setattr(http, "send", slow_send)
    asyncio.run(overlap())

    assert payment["status"] == "canceled"
    assert statuses(db) == {"order": "cancelled"}
    assert attempts(db) == [("cancelled", 0)]
    assert rows(db, "SELECT used_count FROM promo_codes") == [(4,)]


def test_the_stripe_payment_is_closed_first(
    shop: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    payment = stripe.add_payment()

    run(db)

    assert payment["status"] == "canceled"
    assert statuses(db) == {"order": "cancelled"}
    assert shop.get("/api/orders/order").json()["payment_warnings"] == []


def test_a_payment_that_succeeded_pays_the_order_once(
    shop: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, promo(used_count=1), order(promo_code_id="promo", promo_code="SAVE5"))
    save(db, attempt(payment_intent_id="pi_1"))
    payment = stripe.add_payment()
    stripe.before[CANCEL] = lambda: stripe.succeed(payment) and None

    run(db)
    run(db)

    assert statuses(db) == {"order": "paid"}
    assert attempts(db) == [("succeeded", 0)]
    assert rows(db, "SELECT count(*) FROM invoices") == [(1,)]
    assert rows(db, "SELECT used_count FROM promo_codes") == [(1,)]


NOT_LOST = [
    http.ConnectionFailed("ReadTimeout"),
    refusal(429, "rate_limit"),
    refusal(500, "server"),
    refusal(401, "api_key_expired"),
    refusal(401, "platform_api_key_expired"),
    refusal(401, "account_invalid"),
    refusal(403, "more_permissions_required"),
    refusal(404, "resource_missing"),
    reply(403, {"error": {"type": "invalid_request_error"}}),
]


@pytest.mark.parametrize("answer", NOT_LOST)
def test_an_unclear_answer_leaves_the_order_for_the_next_run(
    shop: TestClient, db: Database, stripe: FakeStripe, answer: Any
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    stripe.add_payment()
    stripe.answers = {CANCEL: answer, "GET payment_intents": answer}

    run(db)

    assert statuses(db) == {"order": "pending"}
    assert attempts(db) == [("open", 0)]
    assert "GET accounts" not in stripe.calls

    stripe.answers = {}
    run(db)
    assert statuses(db) == {"order": "cancelled"}


@pytest.mark.parametrize("status", ["creating", "open", "failed"])
def test_an_expired_qr_on_a_lost_account_is_closed_with_a_warning(
    shop: TestClient, db: Database, stripe: FakeStripe, caplog: Any, status: str
) -> None:
    save(db, promo(used_count=1), order(promo_code_id="promo", promo_code="SAVE5"))
    payment_id = None if status == "creating" else "pi_1"
    save(db, attempt(status=status, payment_intent_id=payment_id, created_at=ago(minutes=61)))
    stripe.revoked.add(ACCOUNT)

    run(db)
    run(db)

    assert statuses(db) == {"order": "cancelled"}
    assert attempts(db) == [("cancelled", 1)]
    assert rows(db, "SELECT used_count FROM promo_codes") == [(0,)]
    warning = {
        "order_id": "order",
        "order_no": "ORD-000001",
        "order_status": "cancelled",
        "amount_cents": 1000,
        "reason": "access_lost",
    }
    assert shop.get("/api/orders/order").json()["payment_warnings"] == [warning]
    assert shop.get("/api/orders").json()["payment_warnings"] == [warning]
    assert ACCOUNT not in caplog.text


def test_a_lost_account_waits_until_the_qr_has_expired(
    shop: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1", created_at=ago(minutes=59)))
    stripe.revoked.add(ACCOUNT)

    run(db)

    assert statuses(db) == {"order": "pending"}
    assert attempts(db) == [("open", 0)]


@pytest.mark.parametrize(
    "answer", [refusal(403, "account_invalid"), refusal(401, "x"), http.ConnectionFailed("Timeout")]
)
def test_a_key_that_cannot_open_the_demo_account_proves_nothing(
    shop: TestClient, db: Database, stripe: FakeStripe, answer: Any
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    stripe.revoked.add(ACCOUNT)
    stripe.answers["GET accounts"] = answer

    run(db)

    assert statuses(db) == {"order": "pending"}
    assert attempts(db) == [("open", 0)]


def test_without_a_demo_account_lost_access_is_not_confirmed(
    shop: TestClient, db: Database, stripe: FakeStripe, caplog: Any
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    stripe.revoked.add(ACCOUNT)

    run(db, demo_stripe_account_id=None)

    assert statuses(db) == {"order": "pending"}
    assert "DEMO_STRIPE_ACCOUNT_ID is not set" in caplog.text


def test_a_payment_recorded_while_access_is_checked_wins(
    shop: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    stripe.revoked.add(ACCOUNT)

    def pay() -> None:
        connection = db._binding.connection
        connection.execute("UPDATE payment_attempts SET status = 'succeeded'")
        connection.execute("UPDATE orders SET status = 'paid', payment_method = 'paynow_stripe'")

    stripe.before["GET accounts"] = pay

    run(db)

    assert statuses(db) == {"order": "paid"}
    assert attempts(db) == [("succeeded", 0)]


def test_the_owner_cannot_cancel_a_lost_order_by_hand(
    shop: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    stripe.revoked.add(ACCOUNT)

    response = shop.post("/api/orders/order/cancel")

    assert response.json()["error"]["code"] == "PAYMENT_UNCERTAIN"
    assert statuses(db) == {"order": "pending"}


@pytest.mark.parametrize("fault", ["stripe", "crash"])
def test_one_failing_order_does_not_stop_the_others(
    shop: TestClient, db: Database, stripe: FakeStripe, caplog: Any, fault: str
) -> None:
    save(db, owner(id="other", google_sub="other"))
    for number in range(1, 6):
        shop_id = "other" if number > 3 else "owner"
        values = {"id": f"o{number}", "order_no": number, "idempotency_key": str(number)}
        save(db, order(owner_id=shop_id, **values))
    save(db, attempt(order_id="o3", payment_intent_id="pi_1"))
    failure = RuntimeError("private detail") if fault == "crash" else refusal(500, "server")
    stripe.answers[CANCEL] = failure

    run(db)

    assert statuses(db) == {
        "o1": "cancelled",
        "o2": "cancelled",
        "o3": "pending",
        "o4": "cancelled",
        "o5": "cancelled",
    }
    assert "o3" in caplog.text and "private detail" not in caplog.text
    if fault == "crash":
        assert "Old order o3 failed: RuntimeError at unpaid_orders.py:" in caplog.text


def test_a_run_cancels_at_most_ten_orders(shop: TestClient, db: Database) -> None:
    save(
        db,
        *[order(id=str(n), order_no=n, idempotency_key=str(n)) for n in range(1, 13)],
    )

    run(db)
    assert sorted(statuses(db).values()).count("cancelled") == 10
    run(db)
    assert set(statuses(db).values()) == {"cancelled"}


def test_the_nightly_job_deletes_expired_sessions_and_old_counters(
    shop: TestClient, db: Database
) -> None:
    today = singapore_day(datetime.now(UTC))
    visitor = {"user_id": None, "shop_id": None, "demo_role": "owner"}
    later = utc_text(datetime.now(UTC) + timedelta(hours=1))
    save(
        db,
        session(id_hash="expired", expires_at=ago(seconds=1), **visitor),
        session(id_hash="current", expires_at=later, **visitor),
        usage(key="demo-sign-in:abc"),
        usage(key="demo-sign-in:abc", day=today),
        owner(id="past", google_sub="past"),
        Statement("INSERT INTO sessions VALUES ('old', 'past', ?)", (ago(seconds=1),)),
    )

    run(db, NIGHTLY)
    run(db, NIGHTLY)

    hashes = {id_hash for (id_hash,) in rows(db, "SELECT id_hash FROM member_sessions")}
    assert "current" in hashes and "expired" not in hashes
    assert rows(db, "SELECT * FROM sessions") == []
    assert rows(db, "SELECT day FROM usage_counters") == [(today,)]


def test_invitations_are_deleted_seven_days_after_they_expire(
    shop: TestClient, db: Database
) -> None:
    later = utc_text(datetime.now(UTC) + timedelta(hours=1))
    for name, expires_at in [
        ("old", ago(days=7, minutes=1)),
        ("expired", ago(days=6, hours=23)),
        ("open", later),
    ]:
        save(db, invitation(id=name, email=f"{name}@example.test", expires_at=expires_at))

    run(db, NIGHTLY)

    assert rows(db, "SELECT id FROM invitations ORDER BY id") == [("expired",), ("open",)]


def test_a_failing_nightly_job_does_not_stop_the_next(
    shop: TestClient, db: Database, monkeypatch: pytest.MonkeyPatch, caplog: Any
) -> None:
    async def fail(db: Database) -> None:
        raise RuntimeError("private detail")

    monkeypatch.setattr(scheduled_jobs.sessions, "delete_expired", fail)
    save(db, usage())

    run(db, NIGHTLY)

    assert rows(db, "SELECT day FROM usage_counters") == []
    assert rows(db, "SELECT count(*) > 0 FROM items") == [(1,)]
    assert "Deleting expired sessions failed: RuntimeError at scheduled_jobs.py:" in caplog.text
    assert re.search(r"test_scheduled_jobs\.py:\d+ fail$", caplog.text, re.MULTILINE)
    assert "private detail" not in caplog.text
