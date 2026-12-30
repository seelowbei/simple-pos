import asyncio
from collections.abc import Callable
from typing import Any

import pytest
from fake_stripe import ACCOUNT, READY, FakeStripe, refusal, reply
from fastapi import FastAPI
from fastapi.testclient import TestClient
from rows import attempt, order, promo

from app.clients import http
from app.db import owners, payment_attempts
from app.db.database import Database, Param, Statement
from app.services.payments import mark_paid

TIMEOUT = http.ConnectionFailed("ReadTimeout")
NO_ANSWERS = [
    TIMEOUT,
    refusal(500, "server"),
    refusal(429, "rate_limit"),
    refusal(409, "idempotency_key_in_use", "idempotency_error"),
    refusal(400, "other_parameters", "idempotency_error"),
    reply(200, []),
    reply(200, {"id": "pi_1"}),
]


@pytest.fixture
def shop(open_shop: Callable[..., TestClient], stripe: FakeStripe) -> TestClient:
    return open_shop(**READY)


def save(db: Database, *statements: Statement) -> None:
    asyncio.run(db.batch(statements))


def rows(db: Database, sql: str, *params: Param) -> list[tuple]:
    return [tuple(row.values()) for row in asyncio.run(db.fetch_all(Statement(sql, params)))]


def failure(response: Any) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


def ask_qr(client: TestClient, order_id: str = "order") -> Any:
    return client.post(f"/api/orders/{order_id}/pay/paynow", json={"method": "auto"})


def check(client: TestClient, order_id: str = "order") -> Any:
    return client.post(f"/api/orders/{order_id}/payment-check")


def pay_cash(client: TestClient) -> Any:
    return client.post("/api/orders/order/pay/cash", json={"received_cents": 1000})


def cancel(client: TestClient) -> Any:
    return client.post("/api/orders/order/cancel")


CLOSING = [pay_cash, cancel, ask_qr]


def attempts(db: Database) -> list[tuple]:
    return rows(db, "SELECT status, payment_intent_id FROM payment_attempts ORDER BY rowid")


def order_state(db: Database) -> tuple:
    [(status, method)] = rows(db, "SELECT status, payment_method FROM orders")
    [(invoices,)] = rows(db, "SELECT count(*) FROM invoices")
    return status, method, invoices


UNPAID = ("pending", None, 0)
PAID = ("paid", "paynow_stripe", 1)


def test_a_qr_is_made_on_the_shops_account(
    shop: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order())

    response = ask_qr(shop)

    [(attempt_id, created_at)] = rows(db, "SELECT id, created_at FROM payment_attempts")
    assert response.status_code == 200, response.text
    qr = response.json()
    saved = shop.get("/api/orders/order").json()["stripe_payment"]
    assert qr == {
        "method": "stripe",
        "amount_cents": 1000,
        "qr_data": "https://qr.test/pi_1",
        "expires_at": saved["expires_at"],
    }
    assert saved["status"] == "open" and created_at < saved["expires_at"]
    assert attempts(db) == [("open", "pi_1")]
    assert order_state(db) == UNPAID
    [(headers, form)] = stripe.requests
    assert (headers["Stripe-Account"], headers["Idempotency-Key"]) == (ACCOUNT, attempt_id)
    assert form == {
        "amount": "1000",
        "currency": "sgd",
        "confirm": "true",
        "automatic_payment_methods[enabled]": "true",
        "automatic_payment_methods[allow_redirects]": "never",
        "payment_method_data[type]": "paynow",
        "metadata[attempt_id]": attempt_id,
        "metadata[order_id]": "order",
    }


@pytest.mark.parametrize(
    ("link", "total"),
    [
        ({}, 1000),
        (READY | {"stripe_status": "incomplete"}, 1000),
        (READY | {"stripe_linked": 0, "stripe_status": "not_connected"}, 1000),
        (READY, 49),
        (READY, 0),
    ],
)
def test_a_qr_needs_a_ready_account_and_fifty_cents(
    open_shop: Callable[..., TestClient],
    db: Database,
    stripe: FakeStripe,
    link: dict[str, Param],
    total: int,
) -> None:
    shop = open_shop(**link)
    save(db, order(subtotal_cents=total, total_cents=total))

    assert failure(ask_qr(shop)) == (422, "PAYNOW_UNAVAILABLE")
    assert stripe.calls == [] and attempts(db) == []


def test_fifty_cents_is_enough(shop: TestClient, db: Database) -> None:
    save(db, order(subtotal_cents=50, total_cents=50))

    assert ask_qr(shop).json()["amount_cents"] == 50


@pytest.mark.parametrize("values", [{"status": "cancelled"}, {"status": "paid"}])
def test_only_an_unpaid_order_gets_a_qr(
    shop: TestClient, db: Database, stripe: FakeStripe, values: dict[str, Param]
) -> None:
    save(db, order(**values))

    assert failure(ask_qr(shop)) == (409, "ORDER_NOT_PENDING")
    assert stripe.calls == []


def test_a_new_qr_closes_the_old_one(shop: TestClient, db: Database, stripe: FakeStripe) -> None:
    save(db, order())

    first, second = ask_qr(shop).json(), ask_qr(shop).json()

    assert first["qr_data"] != second["qr_data"]
    assert attempts(db) == [("cancelled", "pi_1"), ("open", "pi_2")]
    assert stripe.payments["pi_1"]["status"] == "canceled"


@pytest.mark.parametrize("answer", NO_ANSWERS)
def test_without_a_clear_answer_the_attempt_stays_live(
    shop: TestClient, db: Database, stripe: FakeStripe, answer: Any
) -> None:
    save(db, order())
    stripe.answers["POST payment_intents"] = answer

    response = ask_qr(shop)

    assert failure(response) == (502, "STRIPE_ERROR")
    assert "private" not in response.text
    assert attempts(db) == [("creating", None)]


@pytest.mark.parametrize("status", [400, 401, 402, 403, 404])
def test_a_refused_qr_ends_the_attempt(
    shop: TestClient, db: Database, stripe: FakeStripe, status: int
) -> None:
    save(db, order())
    stripe.answers["POST payment_intents"] = refusal(status, "refused")

    assert failure(ask_qr(shop)) == (502, "STRIPE_ERROR")
    assert attempts(db) == [("cancelled", None)]
    assert pay_cash(shop).json()["status"] == "paid"


@pytest.mark.parametrize("change", [{"next_action": None}, {"amount": 1}])
def test_a_payment_without_the_right_qr_is_not_shown(
    shop: TestClient, db: Database, stripe: FakeStripe, change: dict[str, Any]
) -> None:
    save(db, order())
    stripe.answers["POST payment_intents"] = reply(200, stripe.add_payment() | change)

    assert failure(ask_qr(shop)) == (502, "STRIPE_ERROR")
    assert attempts(db) == [("open", "pi_1")]


def test_a_lost_answer_is_recovered_before_a_new_qr(
    shop: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order())
    stripe.lost.add("POST payment_intents")
    assert failure(ask_qr(shop)) == (502, "STRIPE_ERROR")

    assert ask_qr(shop).status_code == 200

    assert attempts(db) == [("cancelled", "pi_1"), ("open", "pi_2")]
    assert stripe.payments["pi_1"]["status"] == "canceled"
    keys = [h["Idempotency-Key"] for h, _ in stripe.requests if "Idempotency-Key" in h]
    assert keys[0] == keys[1] != keys[2]


def test_two_requests_cannot_both_make_a_qr(
    shop: TestClient, db: Database, stripe: FakeStripe, monkeypatch: pytest.MonkeyPatch
) -> None:
    save(db, order(), attempt())

    async def none_yet(*args: Any, **values: Any) -> None:
        return None

    monkeypatch.setattr(payment_attempts, "find_live", none_yet)

    assert failure(ask_qr(shop)) == (409, "PAYMENT_LIVE")
    assert stripe.calls == [] and attempts(db) == [("open", None)]


@pytest.mark.parametrize(
    ("change", "code"),
    [
        ("UPDATE orders SET status = 'cancelled'", (409, "ORDER_NOT_PENDING")),
        ("UPDATE owners SET stripe_linked = 0", (422, "PAYNOW_UNAVAILABLE")),
    ],
)
def test_a_change_while_the_old_qr_closes_stops_the_new_one(
    shop: TestClient, db: Database, stripe: FakeStripe, change: str, code: tuple[int, str]
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    stripe.add_payment()
    stripe.before["POST payment_intents cancel"] = lambda: _run_elsewhere(db, change)

    assert failure(ask_qr(shop)) == code
    assert attempts(db) == [("cancelled", "pi_1")]


def _run_elsewhere(db: Database, sql: str) -> None:
    db._binding.connection.execute(sql)


@pytest.mark.parametrize(
    ("attempt_status", "order_status", "code"),
    [
        ("cancelled", "pending", (502, "STRIPE_ERROR")),
        ("cancelled", "cancelled", (409, "ORDER_NOT_PENDING")),
        ("succeeded", "paid", (409, "ORDER_NOT_PENDING")),
    ],
)
def test_a_qr_closed_while_it_was_made_is_not_shown(
    shop: TestClient,
    db: Database,
    stripe: FakeStripe,
    attempt_status: str,
    order_status: str,
    code: tuple[int, str],
) -> None:
    save(db, order())

    def close() -> None:
        _run_elsewhere(db, f"UPDATE payment_attempts SET status = '{attempt_status}'")
        _run_elsewhere(db, f"UPDATE orders SET status = '{order_status}'")

    stripe.before["POST payment_intents"] = close

    assert failure(ask_qr(shop)) == code
    assert attempts(db)[0][0] == attempt_status


@pytest.mark.parametrize("status", ["open", "failed"])
@pytest.mark.parametrize(("act", "result"), [(pay_cash, "paid"), (cancel, "cancelled")])
def test_cash_and_cancel_close_the_stripe_payment_first(
    shop: TestClient, db: Database, stripe: FakeStripe, status: str, act: Any, result: str
) -> None:
    save(db, order(), attempt(status=status, payment_intent_id="pi_1"))
    payment = stripe.add_payment()

    response = act(shop)

    assert (response.status_code, response.json()["status"]) == (200, result)
    assert payment["status"] == "canceled"
    assert attempts(db) == [("cancelled", "pi_1")]


def test_too_little_cash_leaves_the_qr_open(
    shop: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))

    response = shop.post("/api/orders/order/pay/cash", json={"received_cents": 999})

    assert failure(response) == (422, "CASH_TOO_LOW")
    assert stripe.calls == []


@pytest.mark.parametrize("act", CLOSING)
def test_a_payment_made_while_closing_pays_the_order(
    shop: TestClient, db: Database, stripe: FakeStripe, act: Any
) -> None:
    save(db, promo(used_count=1), order(promo_code_id="promo", promo_code="SAVE5"))
    save(db, attempt(payment_intent_id="pi_1"))
    payment = stripe.add_payment()
    stripe.before["POST payment_intents cancel"] = lambda: stripe.succeed(payment) and None

    assert failure(act(shop)) == (409, "ORDER_NOT_PENDING")
    assert order_state(db) == PAID
    assert attempts(db) == [("succeeded", "pi_1")]
    assert rows(db, "SELECT used_count FROM promo_codes") == [(1,)]


@pytest.mark.parametrize("act", CLOSING)
def test_a_payment_whose_id_was_lost_can_still_pay_the_order(
    shop: TestClient, db: Database, stripe: FakeStripe, act: Any
) -> None:
    save(db, order(), attempt(status="creating"))
    stripe.keys["attempt"] = stripe.succeed(stripe.add_payment())["id"]

    assert failure(act(shop)) == (409, "ORDER_NOT_PENDING")
    assert order_state(db) == PAID
    assert attempts(db) == [("succeeded", "pi_1")]


def test_a_payment_already_cancelled_at_stripe_is_closed(
    shop: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    stripe.lost.add("POST payment_intents cancel")
    stripe.add_payment()

    assert failure(cancel(shop)) == (502, "PAYMENT_UNCERTAIN")
    assert attempts(db) == [("open", "pi_1")]
    assert cancel(shop).json()["status"] == "cancelled"
    assert attempts(db) == [("cancelled", "pi_1")]


@pytest.mark.parametrize("act", CLOSING)
@pytest.mark.parametrize("answer", NO_ANSWERS)
@pytest.mark.parametrize("status", ["creating", "open"])
def test_an_unclear_close_changes_nothing(
    shop: TestClient, db: Database, stripe: FakeStripe, act: Any, answer: Any, status: str
) -> None:
    payment_id = "pi_1" if status == "open" else None
    save(db, order(), attempt(status=status, payment_intent_id=payment_id))
    stripe.add_payment()
    name = "POST payment_intents cancel" if status == "open" else "POST payment_intents"
    stripe.answers[name] = answer

    assert failure(act(shop)) == (502, "PAYMENT_UNCERTAIN")
    assert order_state(db) == UNPAID
    assert attempts(db) == [(status, payment_id)]


@pytest.mark.parametrize(
    "found",
    [
        TIMEOUT,
        refusal(403, "account_invalid"),
        {"status": "processing"},
        {"status": "requires_action"},
        {"status": "succeeded", "amount_received": 999},
    ],
)
def test_a_refused_cancel_needs_a_clear_status(
    shop: TestClient, db: Database, stripe: FakeStripe, found: Any
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    payment = stripe.add_payment()
    stripe.answers["POST payment_intents cancel"] = refusal(400, "unexpected_state")
    if isinstance(found, dict):
        found = reply(200, payment | found)
    stripe.answers["GET payment_intents"] = found

    assert failure(cancel(shop)) == (502, "PAYMENT_UNCERTAIN")
    assert order_state(db) == UNPAID
    assert attempts(db) == [("open", "pi_1")]


@pytest.mark.parametrize("status", [400, 402, 404])
def test_a_payment_stripe_never_made_is_closed(
    shop: TestClient, db: Database, stripe: FakeStripe, status: int
) -> None:
    save(db, order(), attempt(status="creating"))
    stripe.answers["POST payment_intents"] = refusal(status, "refused")

    assert cancel(shop).json()["status"] == "cancelled"
    assert attempts(db) == [("cancelled", None)]


@pytest.mark.parametrize("status", [401, 403])
def test_lost_access_does_not_prove_that_no_payment_was_made(
    shop: TestClient, db: Database, stripe: FakeStripe, status: int
) -> None:
    save(db, order(), attempt(status="creating"))
    stripe.answers["POST payment_intents"] = refusal(status, "account_invalid")

    assert failure(cancel(shop)) == (502, "PAYMENT_UNCERTAIN")
    assert attempts(db) == [("creating", None)]


def test_closing_uses_the_account_the_qr_was_made_on(
    open_shop: Callable[..., TestClient], db: Database, stripe: FakeStripe
) -> None:
    shop = open_shop(**READY | {"stripe_account_id": "acct_newer"})
    save(db, order(), attempt(payment_intent_id="pi_1"))
    stripe.add_payment()

    assert cancel(shop).status_code == 200
    assert stripe.requests[0][0]["Stripe-Account"] == ACCOUNT


@pytest.mark.parametrize("act", [pay_cash, cancel])
def test_a_finished_order_is_returned_without_asking_stripe(
    shop: TestClient, db: Database, stripe: FakeStripe, act: Any
) -> None:
    save(db, order())
    first = act(shop).json()

    assert act(shop).json() == first
    assert stripe.calls == []


def test_checking_a_paid_payment_pays_the_order_once(
    shop: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    stripe.succeed(stripe.add_payment())

    first, second = check(shop), check(shop)

    assert first.status_code == 200, first.text
    assert (first.json()["status"], first.json()["payment_method"]) == ("paid", "paynow_stripe")
    assert first.json()["stripe_payment"]["status"] == "succeeded"
    assert second.json() == first.json()
    assert order_state(db) == PAID
    assert stripe.calls == ["GET payment_intents"]


@pytest.mark.parametrize(
    ("status", "saved"),
    [
        ("requires_action", "open"),
        ("processing", "open"),
        ("requires_payment_method", "failed"),
        ("canceled", "cancelled"),
    ],
)
def test_checking_an_unpaid_payment(
    shop: TestClient, db: Database, stripe: FakeStripe, status: str, saved: str
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    stripe.add_payment(status=status)

    checked = check(shop).json()

    assert (checked["status"], checked["stripe_payment"]["status"]) == ("pending", saved)
    assert order_state(db) == UNPAID


def test_checking_recovers_a_lost_payment(
    shop: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order(), attempt(status="creating"))
    stripe.keys["attempt"] = stripe.succeed(stripe.add_payment())["id"]

    assert check(shop).json()["status"] == "paid"
    assert attempts(db) == [("succeeded", "pi_1")]


def test_checking_a_payment_stripe_never_made(
    shop: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order(), attempt(status="creating"))
    stripe.answers["POST payment_intents"] = refusal(400, "refused")

    assert check(shop).json()["stripe_payment"]["status"] == "cancelled"


@pytest.mark.parametrize("answer", [*NO_ANSWERS, refusal(403, "account_invalid")])
@pytest.mark.parametrize(
    ("status", "payment_id", "name"),
    [("open", "pi_1", "GET payment_intents"), ("creating", None, "POST payment_intents")],
)
def test_checking_while_stripe_does_not_answer(
    shop: TestClient,
    db: Database,
    stripe: FakeStripe,
    answer: Any,
    status: str,
    payment_id: str | None,
    name: str,
) -> None:
    save(db, order(), attempt(status=status, payment_intent_id=payment_id))
    stripe.answers[name] = answer

    assert failure(check(shop)) == (502, "STRIPE_ERROR")
    assert attempts(db) == [(status, payment_id)]


@pytest.mark.parametrize(
    "change",
    [
        {"amount": 999, "amount_received": 999},
        {"amount_received": 999},
        {"currency": "usd"},
        {"livemode": True},
        {"metadata": {"attempt_id": "attempt", "order_id": "other"}},
        {"metadata": {}},
    ],
)
def test_a_payment_that_does_not_match_is_never_accepted(
    shop: TestClient, db: Database, stripe: FakeStripe, change: dict[str, Any]
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    stripe.succeed(stripe.add_payment()).update(change)

    assert failure(check(shop)) == (502, "PAYMENT_UNCERTAIN")
    assert order_state(db) == UNPAID


@pytest.mark.parametrize("values", [{}, {"status": "cancelled"}, {"status": "paid"}])
def test_checking_without_a_live_attempt_does_not_ask_stripe(
    shop: TestClient, db: Database, stripe: FakeStripe, values: dict[str, Param]
) -> None:
    save(db, order(**values), attempt(status="cancelled", payment_intent_id="pi_1"))

    assert check(shop).status_code == 200
    assert stripe.calls == []


@pytest.mark.parametrize("act", [ask_qr, check, pay_cash, cancel])
def test_another_shops_order_is_not_found(
    shop: TestClient,
    open_shop: Callable[..., TestClient],
    db: Database,
    stripe: FakeStripe,
    act: Any,
) -> None:
    other = open_shop(id="other", **READY | {"stripe_account_id": "acct_other"})
    save(db, order(), attempt(payment_intent_id="pi_1"))
    stripe.succeed(stripe.add_payment())

    assert failure(act(other)) == (404, "NOT_FOUND")
    assert stripe.calls == []
    assert order_state(db) == UNPAID and attempts(db) == [("open", "pi_1")]


@pytest.mark.parametrize("act", [ask_qr, check])
def test_payment_requests_must_come_from_the_app(
    shop: TestClient, db: Database, stripe: FakeStripe, act: Any
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    shop.headers["Origin"] = "https://other.test"

    assert failure(act(shop)) == (403, "BAD_ORIGIN")
    assert stripe.calls == []


@pytest.mark.parametrize("method", ["cash", None])
def test_a_late_payment_is_recorded_without_changing_the_order(
    shop: TestClient, db: Database, method: str | None
) -> None:
    status = "paid" if method else "cancelled"
    save(db, order(status=status, payment_method=method), attempt(status="cancelled"))

    with pytest.raises(Exception, match="already paid|was cancelled"):
        asyncio.run(
            mark_paid(
                db,
                "owner",
                "order",
                "paynow_stripe",
                attempt_id="attempt",
                payment_intent_id="pi_1",
            )
        )

    assert attempts(db) == [("succeeded", "pi_1")]
    assert order_state(db) == (status, method, 0)
    [warning] = shop.get("/api/orders").json()["payment_warnings"]
    assert warning["order_status"] == status


def test_errors_and_logs_hold_no_secrets(
    shop: TestClient, app: FastAPI, db: Database, stripe: FakeStripe, caplog: Any
) -> None:
    save(db, order())
    stripe.answers["POST payment_intents"] = refusal(400, "refused")

    response = ask_qr(shop)

    assert "POST payment_intents returned 400 refused" in caplog.text
    for private in ("sk_test", "whsec", "private detail"):
        assert private not in caplog.text + response.text


def test_disconnecting_during_a_sale_cannot_leave_a_live_attempt(
    shop: TestClient, db: Database
) -> None:
    save(db, order(), attempt())

    save(db, owners.disconnect_stripe("owner"))

    assert rows(db, "SELECT stripe_linked FROM owners") == [(1,)]
