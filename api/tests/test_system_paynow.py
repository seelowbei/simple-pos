import asyncio
import logging
from collections.abc import Callable
from typing import Any

import pytest
from fake_stripe import READY, FakeStripe, refusal, stripe_settings
from fastapi import FastAPI
from fastapi.testclient import TestClient
from rows import attempt, item, order, order_line

from app.config import Settings
from app.db import payment_attempts
from app.db.database import Database, Param, Statement
from app.dependencies import get_settings
from app.domain.paynow_qr import PayNowDetails, preview_text, qr_text

SAVED = {"paynow_type": "uen", "paynow_value": "00000000X", "paynow_name": "TEST SHOP"}
DETAILS = PayNowDetails("uen", "00000000X", "TEST SHOP")
BODY = {"type": "uen", "value": "00000000X", "display_name": "TEST SHOP", "is_own_number": True}
SHOWN = {"system_qr_shown_at": "2026-01-01T00:00:00Z"}
DEMO = {"id": "demo", "is_demo": 1, "google_sub": None}


@pytest.fixture
def shop(open_shop: Callable[..., TestClient], stripe: FakeStripe) -> TestClient:
    return open_shop(**SAVED)


@pytest.fixture
def stripe_shop(open_shop: Callable[..., TestClient], stripe: FakeStripe) -> TestClient:
    return open_shop(**SAVED, **READY)


def save(db: Database, *statements: Statement) -> None:
    asyncio.run(db.batch(statements))


def rows(db: Database, sql: str) -> list[tuple]:
    return [tuple(row.values()) for row in asyncio.run(db.fetch_all(Statement(sql)))]


def failure(response: Any) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


def ask_qr(client: TestClient, method: str = "system") -> Any:
    return client.post("/api/orders/order/pay/paynow", json={"method": method})


def confirm(client: TestClient) -> Any:
    return client.post("/api/orders/order/confirm-paynow")


def shown_at(db: Database) -> str | None:
    [(value,)] = rows(db, "SELECT system_qr_shown_at FROM orders")
    return value


def use_demo_number(app: FastAPI, **values: Any) -> None:
    async def test_settings() -> Settings:
        return stripe_settings(**values)

    app.dependency_overrides[get_settings] = test_settings


# Settings


def test_details_are_saved_and_shown_with_a_preview(shop: TestClient, db: Database) -> None:
    details = {"type": "mobile", "value": "0000 0000", "display_name": " NEW NAME "}

    response = shop.put("/api/settings/paynow", json=details | {"is_own_number": True})

    preview = preview_text(PayNowDetails("mobile", "+6500000000", "NEW NAME"))
    assert response.status_code == 200, response.text
    assert response.json() == {
        "stripe_status": "not_connected",
        "paynow": {
            "type": "mobile",
            "value": "+6500000000",
            "display_name": "NEW NAME",
            "preview_qr_data": preview,
        },
    }
    assert shop.get("/api/settings/payments").json() == response.json()


def test_a_new_shop_has_no_details(open_shop: Callable[..., TestClient]) -> None:
    assert open_shop().get("/api/settings/payments").json()["paynow"] is None


def test_saving_details_keeps_the_stripe_status(stripe_shop: TestClient) -> None:
    response = stripe_shop.put("/api/settings/paynow", json=BODY)

    assert response.json()["stripe_status"] == "ready"


def test_disconnecting_stripe_keeps_the_details(stripe_shop: TestClient) -> None:
    response = stripe_shop.delete("/api/stripe/connect")

    assert response.json()["stripe_status"] == "not_connected"
    assert response.json()["paynow"]["value"] == "00000000X"


@pytest.mark.parametrize(
    "change",
    [
        {"is_own_number": False},
        {"is_own_number": None},
        {"type": "nric"},
        {"type": "mobile"},
        {"value": "00000000É"},
        {"display_name": "Café"},
        {"display_name": "A" * 26},
        {"amount_cents": 1},
    ],
)
def test_wrong_details_change_nothing(
    shop: TestClient, db: Database, change: dict[str, Any]
) -> None:
    response = shop.put("/api/settings/paynow", json=BODY | {"value": "11111111X"} | change)

    assert failure(response) == (422, "VALIDATION")
    assert "11111111X" not in response.text
    assert rows(db, "SELECT paynow_type, paynow_value, paynow_name FROM owners") == [
        tuple(SAVED.values())
    ]


def test_the_owner_must_say_the_number_is_theirs(shop: TestClient) -> None:
    body = {name: value for name, value in BODY.items() if name != "is_own_number"}

    assert failure(shop.put("/api/settings/paynow", json=body)) == (422, "VALIDATION")


def test_saving_changes_only_this_shop(open_shop: Callable[..., TestClient], db: Database) -> None:
    shop, _ = open_shop(), open_shop(id="other", **SAVED)

    shop.put("/api/settings/paynow", json=BODY | {"value": "11111111X"})

    assert rows(db, "SELECT id, paynow_value FROM owners ORDER BY id") == [
        ("other", "00000000X"),
        ("owner", "11111111X"),
    ]


# Showing the QR


@pytest.mark.parametrize("method", ["system", "auto"])
def test_the_qr_has_the_saved_total_and_order_number(
    shop: TestClient, db: Database, stripe: FakeStripe, method: str
) -> None:
    save(db, order(order_no=123, subtotal_cents=4005, total_cents=4005))

    response = ask_qr(shop, method)

    assert response.status_code == 200, response.text
    assert response.json() == {
        "method": "system",
        "amount_cents": 4005,
        "qr_data": qr_text(DETAILS, amount_cents=4005, reference="ORD-000123"),
        "reference": "ORD-000123",
    }
    assert shown_at(db) is not None
    assert rows(db, "SELECT status FROM orders") == [("pending",)]
    assert stripe.calls == []


def test_auto_uses_stripe_when_it_is_ready(stripe_shop: TestClient, db: Database) -> None:
    save(db, order())

    assert ask_qr(stripe_shop, "auto").json()["method"] == "stripe"
    assert shown_at(db) is None


@pytest.mark.parametrize(("total", "method"), [(1, "system"), (49, "system"), (50, "stripe")])
def test_auto_uses_the_shops_qr_under_fifty_cents(
    stripe_shop: TestClient, db: Database, total: int, method: str
) -> None:
    save(db, order(subtotal_cents=total, total_cents=total))

    assert ask_qr(stripe_shop, "auto").json()["method"] == method


@pytest.mark.parametrize("status", ["incomplete", "under_review", "not_connected"])
def test_auto_uses_the_shops_qr_until_stripe_is_ready(
    open_shop: Callable[..., TestClient], db: Database, stripe: FakeStripe, status: str
) -> None:
    shop = open_shop(**SAVED, **READY | {"stripe_status": status})
    save(db, order())

    assert ask_qr(shop, "auto").json()["method"] == "system"


def test_a_stripe_failure_waits_for_the_cashier_to_choose(
    stripe_shop: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order())
    stripe.answers["POST payment_intents"] = refusal(400, "refused")

    assert failure(ask_qr(stripe_shop, "auto")) == (502, "STRIPE_ERROR")
    assert shown_at(db) is None

    assert ask_qr(stripe_shop).json()["method"] == "system"
    assert confirm(stripe_shop).json()["payment_method"] == "paynow_manual"


@pytest.mark.parametrize("method", ["system", "auto"])
@pytest.mark.parametrize(("details", "total"), [({}, 1000), (SAVED, 0)])
def test_a_qr_needs_details_and_an_amount(
    open_shop: Callable[..., TestClient],
    db: Database,
    stripe: FakeStripe,
    method: str,
    details: dict[str, Param],
    total: int,
) -> None:
    shop = open_shop(**details)
    save(db, order(subtotal_cents=total, total_cents=total), attempt(payment_intent_id="pi_1"))

    assert failure(ask_qr(shop, method)) == (422, "PAYNOW_UNAVAILABLE")
    assert shown_at(db) is None and stripe.calls == []


@pytest.mark.parametrize("method", ["system", "auto"])
@pytest.mark.parametrize("status", ["paid", "cancelled"])
def test_only_an_unpaid_order_gets_a_qr(
    shop: TestClient, db: Database, method: str, status: str
) -> None:
    save(db, order(status=status))

    assert failure(ask_qr(shop, method)) == (409, "ORDER_NOT_PENDING")
    assert shown_at(db) is None


@pytest.mark.parametrize("status", ["open", "failed"])
def test_the_stripe_qr_is_closed_first(
    stripe_shop: TestClient, db: Database, stripe: FakeStripe, status: str
) -> None:
    save(db, order(), attempt(status=status, payment_intent_id="pi_1"))
    payment = stripe.add_payment()

    assert ask_qr(stripe_shop).json()["method"] == "system"
    assert payment["status"] == "canceled"
    assert rows(db, "SELECT status FROM payment_attempts") == [("cancelled",)]


def test_no_qr_is_shown_if_the_stripe_payment_may_still_be_open(
    stripe_shop: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    stripe.answers["POST payment_intents cancel"] = refusal(500, "server")

    assert failure(ask_qr(stripe_shop)) == (502, "PAYMENT_UNCERTAIN")
    assert shown_at(db) is None


def test_no_qr_is_shown_if_the_customer_already_paid_with_stripe(
    stripe_shop: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, order(), attempt(payment_intent_id="pi_1"))
    stripe.succeed(stripe.add_payment())

    assert failure(ask_qr(stripe_shop)) == (409, "ORDER_NOT_PENDING")
    assert rows(db, "SELECT payment_method FROM orders") == [("paynow_stripe",)]
    assert shown_at(db) is None


def test_no_qr_is_shown_if_a_stripe_payment_starts_at_the_same_moment(
    stripe_shop: TestClient, db: Database, monkeypatch: pytest.MonkeyPatch
) -> None:
    save(db, order(), attempt())

    async def none_yet(*args: Any, **values: Any) -> None:
        return None

    monkeypatch.setattr(payment_attempts, "find_live", none_yet)

    assert failure(ask_qr(stripe_shop)) == (409, "PAYMENT_LIVE")
    assert shown_at(db) is None


# Confirming


def test_confirming_pays_the_order_and_makes_an_invoice(shop: TestClient, db: Database) -> None:
    save(db, item(), order(), order_line())
    ask_qr(shop)

    paid = confirm(shop)

    assert paid.status_code == 200, paid.text
    order_out = paid.json()
    assert (order_out["status"], order_out["payment_method"]) == ("paid", "paynow_manual")
    assert order_out["invoice"]["invoice_no"] == "INV-000001"
    assert (order_out["cash_received_cents"], order_out["change_cents"]) == (None, None)


def test_a_repeated_confirm_returns_the_same_invoice(shop: TestClient, db: Database) -> None:
    save(db, order(**SHOWN))

    first, second = confirm(shop), confirm(shop)

    assert first.status_code == second.status_code == 200
    assert first.json() == second.json()
    assert rows(db, "SELECT count(*) FROM invoices") == [(1,)]
    assert rows(db, "SELECT next_invoice_no FROM owners") == [(2,)]


def test_simultaneous_confirms_make_one_invoice(
    shop: TestClient, db: Database, monkeypatch: pytest.MonkeyPatch
) -> None:
    save(db, order(**SHOWN))
    binding, batch, first = db._binding, db._binding.batch, []

    async def confirm_between_read_and_write(statements: list[Any]) -> list[dict[str, Any]]:
        if not first and any("INSERT INTO invoices" in s.sql for s in statements):
            first.append(None)
            first.append(await asyncio.to_thread(confirm, shop))
        return await batch(statements)

    monkeypatch.setattr(binding, "batch", confirm_between_read_and_write)

    second = confirm(shop)

    assert first[1].json() == second.json()
    assert second.json()["status"] == "paid"
    assert rows(db, "SELECT count(*) FROM invoices") == [(1,)]
    assert rows(db, "SELECT next_invoice_no FROM owners") == [(2,)]


def test_confirming_needs_the_qr_to_have_been_shown(shop: TestClient, db: Database) -> None:
    save(db, order())

    assert failure(confirm(shop)) == (422, "PAYNOW_UNAVAILABLE")
    assert rows(db, "SELECT status FROM orders") == [("pending",)]


@pytest.mark.parametrize("status", ["creating", "open", "failed"])
def test_confirming_is_refused_while_a_stripe_payment_is_live(
    stripe_shop: TestClient, db: Database, stripe: FakeStripe, status: str
) -> None:
    save(db, order(**SHOWN), attempt(status=status))

    assert failure(confirm(stripe_shop)) == (409, "PAYMENT_LIVE")
    assert rows(db, "SELECT status FROM orders") == [("pending",)]
    assert rows(db, "SELECT count(*) FROM invoices") == [(0,)]
    assert stripe.calls == []


@pytest.mark.parametrize(
    "values", [{"status": "cancelled"}, {"status": "paid", "payment_method": "cash"}]
)
@pytest.mark.parametrize("shown", [{}, SHOWN])
def test_a_closed_order_cannot_be_confirmed(
    shop: TestClient, db: Database, values: dict[str, Param], shown: dict[str, Param]
) -> None:
    save(db, order(**values, **shown))

    assert failure(confirm(shop)) == (409, "ORDER_NOT_PENDING")


@pytest.mark.parametrize("act", [ask_qr, confirm])
def test_another_shops_order_is_not_found(
    shop: TestClient, open_shop: Callable[..., TestClient], db: Database, act: Any
) -> None:
    other = open_shop(id="other", **SAVED)
    save(db, order(**SHOWN))

    assert failure(act(other)) == (404, "NOT_FOUND")
    assert rows(db, "SELECT status, system_qr_shown_at FROM orders") == [
        ("pending", SHOWN["system_qr_shown_at"])
    ]


# Demo shop


def test_the_demo_shop_uses_the_number_from_its_settings(
    app: FastAPI, open_shop: Callable[..., TestClient], db: Database
) -> None:
    use_demo_number(app, demo_paynow_type="mobile", demo_paynow_value="+6500000000")
    demo = open_shop(**DEMO)
    save(db, order(owner_id="demo"))
    details = PayNowDetails("mobile", "+6500000000", "Demo shop")

    qr = ask_qr(demo, "auto").json()

    assert qr["qr_data"] == qr_text(details, amount_cents=1000, reference="ORD-000001")
    assert confirm(demo).json()["payment_method"] == "paynow_manual"
    paynow = demo.get("/api/settings/payments").json()["paynow"]
    assert (paynow["value"], paynow["display_name"]) == ("+6500000000", "Demo shop")
    assert rows(db, "SELECT paynow_value FROM owners") == [(None,)]


def test_the_demo_shops_details_are_locked(open_shop: Callable[..., TestClient]) -> None:
    demo = open_shop(**DEMO)

    assert failure(demo.put("/api/settings/paynow", json=BODY)) == (403, "DEMO_LOCKED")


@pytest.mark.parametrize(
    "values",
    [
        {},
        {"demo_paynow_type": "uen"},
        {"demo_paynow_value": "+6500000000"},
        {"demo_paynow_type": "uen", "demo_paynow_value": "+6500000000"},
    ],
)
def test_a_missing_or_wrong_demo_number_turns_the_qr_off(
    app: FastAPI,
    open_shop: Callable[..., TestClient],
    db: Database,
    caplog: pytest.LogCaptureFixture,
    values: dict[str, str],
) -> None:
    caplog.set_level(logging.DEBUG)
    use_demo_number(app, **values)
    demo = open_shop(**DEMO)
    save(db, order(owner_id="demo"))

    assert failure(ask_qr(demo)) == (422, "PAYNOW_UNAVAILABLE")
    assert demo.get("/api/settings/payments").json()["paynow"] is None
    assert "+6500000000" not in caplog.text
