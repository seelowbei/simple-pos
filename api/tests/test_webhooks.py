import asyncio
import time
from collections.abc import Callable
from typing import Any

import pytest
from fake_stripe import ACCOUNT, READY, FakeStripe, event, refusal, sign, stripe_settings
from fastapi import FastAPI
from fastapi.testclient import TestClient
from rows import attempt, order, owner

from app.config import Settings
from app.db.database import Database, Param, Statement
from app.dependencies import get_settings

SUCCEEDED = "payment_intent.succeeded"
FAILED = "payment_intent.payment_failed"


@pytest.fixture(autouse=True)
def shop(db: Database, stripe: FakeStripe) -> None:
    save(db, owner(**READY))


def save(db: Database, *statements: Statement) -> None:
    asyncio.run(db.batch(statements))


def rows(db: Database, sql: str, *params: Param) -> list[tuple]:
    return [tuple(row.values()) for row in asyncio.run(db.fetch_all(Statement(sql, params)))]


def send(client: TestClient, body: bytes, signature: str | None = None) -> Any:
    headers = {"Stripe-Signature": sign(body) if signature is None else signature}
    return client.post("/api/webhooks/stripe", content=body, headers=headers)


def state(db: Database) -> tuple:
    [(order_status, method)] = rows(db, "SELECT status, payment_method FROM orders")
    [(attempt_status, payment_id)] = rows(
        db, "SELECT status, payment_intent_id FROM payment_attempts"
    )
    [(invoices,)] = rows(db, "SELECT count(*) FROM invoices")
    return order_status, method, attempt_status, payment_id, invoices


UNPAID = ("pending", None, "open", "pi_1", 0)
PAID = ("paid", "paynow_stripe", "succeeded", "pi_1", 1)


@pytest.mark.parametrize("saved_id", ["pi_1", None])
def test_a_repeated_payment_event_creates_one_invoice(
    client: TestClient, db: Database, stripe: FakeStripe, saved_id: str | None
) -> None:
    status = "open" if saved_id else "creating"
    save(db, order(), attempt(status=status, payment_intent_id=saved_id))
    body = event(SUCCEEDED, stripe.succeed(stripe.add_payment()))

    for _ in range(3):
        response = send(client, body)
        assert (response.status_code, response.json()) == (200, {"received": True})

    assert state(db) == PAID
    assert rows(db, "SELECT next_invoice_no FROM owners") == [(2,)]
    assert stripe.calls == []


@pytest.mark.parametrize("kind", ["wrong secret", "old", "other body", "missing v1", "empty"])
def test_a_bad_signature_changes_nothing(
    client: TestClient, db: Database, stripe: FakeStripe, kind: str
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    body = event(SUCCEEDED, stripe.succeed(stripe.add_payment()))
    signature = {
        "wrong secret": sign(body, secret="whsec_other"),
        "old": sign(body, at=time.time() - 301),
        "other body": sign(body + b" "),
        "missing v1": f"t={int(time.time())}",
        "empty": "",
    }[kind]

    response = send(client, body, signature)

    assert (response.status_code, response.json()["error"]["code"]) == (422, "VALIDATION")
    assert state(db) == UNPAID


def test_events_are_refused_without_a_webhook_secret(
    client: TestClient, app: FastAPI, db: Database, stripe: FakeStripe
) -> None:
    async def no_secret() -> Settings:
        return stripe_settings(stripe_webhook_secret=None)

    app.dependency_overrides[get_settings] = no_secret
    save(db, order(), attempt(payment_intent_id="pi_1"))
    body = event(SUCCEEDED, stripe.succeed(stripe.add_payment()))

    assert send(client, body, sign(body, secret="")).status_code == 500
    assert state(db) == UNPAID


@pytest.mark.parametrize("livemode", [True, None, 0])
def test_only_test_mode_events_are_used(
    client: TestClient, db: Database, stripe: FakeStripe, livemode: Any
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    payment = stripe.succeed(stripe.add_payment())

    assert send(client, event(SUCCEEDED, payment, livemode=livemode)).status_code == 200
    forget = event("account.application.deauthorized", {"id": "ca_1"}, livemode=livemode)
    assert send(client, forget).status_code == 200

    assert state(db) == UNPAID
    assert rows(db, "SELECT stripe_linked FROM owners") == [(1,)]


@pytest.mark.parametrize(
    ("change", "account"),
    [
        ({"amount": 999, "amount_received": 999}, ACCOUNT),
        ({"amount_received": 999}, ACCOUNT),
        ({"currency": "usd"}, ACCOUNT),
        ({"id": "pi_other"}, ACCOUNT),
        ({"metadata": {"attempt_id": "attempt", "order_id": "other"}}, ACCOUNT),
        ({}, "acct_other"),
        ({}, None),
    ],
)
def test_a_payment_that_does_not_match_is_logged_and_ignored(
    client: TestClient,
    db: Database,
    stripe: FakeStripe,
    caplog: Any,
    change: dict[str, Any],
    account: str | None,
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    payment = stripe.succeed(stripe.add_payment()) | change

    assert send(client, event(SUCCEEDED, payment, account=account)).status_code == 200
    assert state(db) == UNPAID
    assert "does not match attempt attempt" in caplog.text


@pytest.mark.parametrize("metadata", [{}, {"attempt_id": "other-app", "order_id": "x"}])
def test_payments_from_other_environments_are_ignored(
    client: TestClient, db: Database, stripe: FakeStripe, metadata: dict[str, str]
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    payment = stripe.succeed(stripe.add_payment(metadata=metadata))

    assert send(client, event(SUCCEEDED, payment)).status_code == 200
    assert state(db) == UNPAID


def test_unknown_events_are_ignored(client: TestClient, stripe: FakeStripe) -> None:
    assert send(client, event("charge.succeeded", {"id": "ch_1"})).status_code == 200


def test_a_failed_payment_can_be_replaced(
    client: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    payment = stripe.add_payment(status="requires_payment_method")

    assert send(client, event(FAILED, payment)).status_code == 200
    assert state(db) == ("pending", None, "failed", "pi_1", 0)


def test_events_out_of_order_do_not_undo_a_payment(
    client: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    failed = event(FAILED, stripe.add_payment(status="requires_payment_method"))
    succeeded = event(SUCCEEDED, stripe.succeed(stripe.payments["pi_1"]))

    for body in (failed, succeeded, failed):
        assert send(client, body).status_code == 200

    assert state(db) == PAID


@pytest.mark.parametrize(
    "values",
    [{"status": "cancelled"}, {"status": "paid", "payment_method": "cash"}],
    ids=["cancelled", "paid with cash"],
)
def test_a_late_payment_is_recorded_as_a_warning(
    client: TestClient, db: Database, stripe: FakeStripe, values: dict[str, Param]
) -> None:
    save(db, order(**values), attempt(status="cancelled", payment_intent_id="pi_1"))
    body = event(SUCCEEDED, stripe.succeed(stripe.add_payment()))

    assert [send(client, body).status_code for _ in range(2)] == [200, 200]
    method = values.get("payment_method")
    assert state(db) == (values["status"], method, "succeeded", "pi_1", 0)


def test_a_payment_that_cannot_be_saved_is_sent_again(
    client: TestClient, db: Database, stripe: FakeStripe
) -> None:
    """The old QR was paid while a newer one is live, so the order cannot be settled yet."""
    save(db, order(), attempt(status="cancelled", payment_intent_id="pi_1"), attempt(id="new"))
    body = event(SUCCEEDED, stripe.succeed(stripe.add_payment()))

    assert send(client, body).status_code == 409
    save(db, Statement("UPDATE payment_attempts SET status = 'cancelled' WHERE id = 'new'"))
    assert send(client, body).status_code == 200
    assert rows(db, "SELECT status, payment_method FROM orders") == [("paid", "paynow_stripe")]


@pytest.mark.parametrize(
    ("account", "status"),
    [
        ({}, "ready"),
        ({"charges_enabled": False}, "under_review"),
        ({"charges_enabled": False, "details_submitted": False}, "incomplete"),
    ],
)
def test_an_account_event_saves_the_status_stripe_gives_now(
    client: TestClient, db: Database, stripe: FakeStripe, account: dict[str, Any], status: str
) -> None:
    stripe.add_account(**account)

    assert send(client, event("account.updated", {"id": ACCOUNT})).status_code == 200
    assert rows(db, "SELECT stripe_status FROM owners") == [(status,)]


def test_an_account_event_is_sent_again_if_stripe_does_not_answer(
    client: TestClient, db: Database, stripe: FakeStripe
) -> None:
    stripe.answers["GET accounts"] = refusal(500, "server")

    assert send(client, event("account.updated", {"id": ACCOUNT})).status_code == 500
    assert rows(db, "SELECT stripe_status FROM owners") == [("ready",)]


def test_events_for_unlinked_accounts_are_ignored(
    client: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, Statement("UPDATE owners SET stripe_linked = 0, stripe_status = 'not_connected'"))

    for account in (ACCOUNT, "acct_other"):
        body = event("account.updated", {"id": account}, account=account)
        assert send(client, body).status_code == 200

    assert stripe.calls == []
    assert rows(db, "SELECT stripe_status FROM owners") == [("not_connected",)]


def test_removing_the_app_in_stripe_unlinks_only_that_account(
    client: TestClient, open_shop: Callable[..., TestClient], db: Database
) -> None:
    open_shop(id="two", **READY | {"stripe_account_id": "acct_two"})
    body = event("account.application.deauthorized", {"id": "ca_1", "object": "application"})

    assert [send(client, body).status_code for _ in range(2)] == [200, 200]
    links = "SELECT stripe_account_id, stripe_linked, stripe_status FROM owners ORDER BY id"
    assert rows(db, links) == [(None, 0, "not_connected"), ("acct_two", 1, "ready")]
