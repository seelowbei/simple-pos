import asyncio
from collections.abc import Callable
from typing import Any

import pytest
from fake_stripe import ACCOUNT, READY, FakeStripe, refusal, reply, stripe_settings
from fastapi import FastAPI
from fastapi.testclient import TestClient
from rows import attempt, order

from app.clients import http
from app.config import Settings
from app.db.database import Database, Param, Statement
from app.dependencies import get_settings

SETTINGS_PAGE = "http://localhost:5173/settings/payments"
INCOMPLETE = READY | {"stripe_status": "incomplete"}
UNLINKED = READY | {"stripe_linked": 0, "stripe_status": "not_connected"}
NOT_SET_UP = {"stripe_status": "not_connected", "paynow": None}


def link(db: Database, owner_id: str = "owner") -> tuple:
    columns = "stripe_account_id, stripe_linked, stripe_status"
    statement = Statement(f"SELECT {columns} FROM owners WHERE id = ?", (owner_id,))
    return tuple(asyncio.run(db.fetch_one(statement)).values())


def save(db: Database, *statements: Statement) -> None:
    asyncio.run(db.batch(statements))


def failure(response: Any) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


def test_connecting_creates_an_account_and_opens_onboarding(
    signed_in: TestClient, db: Database, stripe: FakeStripe
) -> None:
    response = signed_in.post("/api/stripe/connect")

    assert (response.status_code, response.json()) == (
        200,
        {"url": "https://connect.stripe.test/acct_new1"},
    )
    assert link(db) == ("acct_new1", 1, "incomplete")
    account, onboarding = (form for _, form in stripe.requests)
    assert account == {
        "dashboard": "full",
        "identity": {"country": "SG"},
        "configuration": {"merchant": {"capabilities": {"paynow_payments": {"requested": True}}}},
        "defaults": {
            "responsibilities": {"fees_collector": "stripe", "losses_collector": "stripe"}
        },
    }
    assert onboarding == {
        "account": "acct_new1",
        "use_case": {
            "type": "account_onboarding",
            "account_onboarding": {"return_url": SETTINGS_PAGE, "refresh_url": SETTINGS_PAGE},
        },
    }


def test_continuing_setup_uses_the_same_account(
    signed_in: TestClient, db: Database, stripe: FakeStripe
) -> None:
    first = signed_in.post("/api/stripe/connect").json()

    assert signed_in.post("/api/stripe/connect").json() == first
    assert stripe.calls.count("POST accounts") == 1


@pytest.mark.parametrize(
    ("account", "status"), [({}, "ready"), ({"charges_enabled": False}, "under_review")]
)
def test_reconnecting_a_finished_account_goes_back_to_settings(
    open_shop: Callable[..., TestClient],
    db: Database,
    stripe: FakeStripe,
    account: dict[str, Any],
    status: str,
) -> None:
    shop = open_shop(**UNLINKED)
    stripe.add_account(**account)

    assert shop.post("/api/stripe/connect").json() == {"url": SETTINGS_PAGE}
    assert link(db) == (ACCOUNT, 1, status)
    assert stripe.calls == ["GET accounts"]


def test_an_account_the_app_cannot_use_is_replaced(
    open_shop: Callable[..., TestClient], db: Database, stripe: FakeStripe
) -> None:
    shop = open_shop(**UNLINKED)

    assert shop.post("/api/stripe/connect").status_code == 200
    assert link(db) == ("acct_new1", 1, "incomplete")


def test_a_simultaneous_connect_keeps_the_first_account(
    signed_in: TestClient, db: Database, stripe: FakeStripe
) -> None:
    def connected_elsewhere() -> None:
        db._binding.connection.execute(
            "UPDATE owners SET stripe_account_id = 'acct_first', stripe_linked = 1,"
            " stripe_status = 'incomplete'"
        )

    stripe.before["POST accounts"] = connected_elsewhere

    response = signed_in.post("/api/stripe/connect")

    assert response.json() == {"url": "https://connect.stripe.test/acct_first"}
    assert link(db) == ("acct_first", 1, "incomplete")


@pytest.mark.parametrize("name", ["POST accounts", "POST account_links"])
@pytest.mark.parametrize(
    "answer", [http.ConnectionFailed("ReadTimeout"), refusal(401, "bad_key"), reply(200, {})]
)
def test_connecting_while_stripe_does_not_answer(
    signed_in: TestClient, stripe: FakeStripe, name: str, answer: Any
) -> None:
    stripe.answers[name] = answer

    response = signed_in.post("/api/stripe/connect")

    assert failure(response) == (502, "STRIPE_ERROR")
    assert "private" not in response.text


def test_a_refused_connect_logs_where_to_find_it_in_stripe(
    signed_in: TestClient, stripe: FakeStripe, caplog: Any
) -> None:
    answer = refusal(403, "more_permissions_required")
    answer.headers["Request-Id"] = "req_fake"
    stripe.answers["POST accounts"] = answer

    assert failure(signed_in.post("/api/stripe/connect")) == (502, "STRIPE_ERROR")
    assert "POST accounts returned 403 more_permissions_required (req_fake)" in caplog.text
    assert "private" not in caplog.text


def test_an_unreadable_account_is_not_replaced(
    open_shop: Callable[..., TestClient], db: Database, stripe: FakeStripe
) -> None:
    shop = open_shop(**INCOMPLETE)
    stripe.answers["GET accounts"] = refusal(401, "bad_key")

    assert failure(shop.post("/api/stripe/connect")) == (502, "STRIPE_ERROR")
    assert link(db) == (ACCOUNT, 1, "incomplete")


def test_connecting_without_a_key(
    signed_in: TestClient, app: FastAPI, stripe: FakeStripe, caplog: Any
) -> None:
    async def no_key() -> Settings:
        return stripe_settings(stripe_secret_key=None)

    app.dependency_overrides[get_settings] = no_key

    assert failure(signed_in.post("/api/stripe/connect")) == (502, "STRIPE_ERROR")
    assert "STRIPE_SECRET_KEY is missing" in caplog.text
    assert stripe.calls == []


@pytest.mark.parametrize(
    ("saved", "calls"),
    [({}, []), (UNLINKED, []), (READY, []), (INCOMPLETE, ["GET accounts"])],
)
def test_settings_ask_stripe_only_while_setup_is_unfinished(
    open_shop: Callable[..., TestClient],
    stripe: FakeStripe,
    saved: dict[str, Param],
    calls: list[str],
) -> None:
    stripe.add_account()
    shop = open_shop(**saved)

    settings = shop.get("/api/settings/payments").json()

    linked = saved.get("stripe_linked") == 1
    assert settings == {"stripe_status": "ready" if linked else "not_connected", "paynow": None}
    assert stripe.calls == calls


@pytest.mark.parametrize(
    "answer", [http.ConnectionFailed("ReadTimeout"), refusal(403, "account_invalid")]
)
def test_settings_still_load_while_stripe_does_not_answer(
    open_shop: Callable[..., TestClient], db: Database, stripe: FakeStripe, answer: Any
) -> None:
    shop = open_shop(**INCOMPLETE)
    stripe.answers["GET accounts"] = answer

    response = shop.get("/api/settings/payments")

    assert (response.status_code, response.json()["stripe_status"]) == (200, "incomplete")
    assert link(db) == (ACCOUNT, 1, "incomplete")


def test_disconnecting_keeps_the_account_id(
    open_shop: Callable[..., TestClient], db: Database, stripe: FakeStripe
) -> None:
    shop = open_shop(**READY)
    save(db, order(status="paid"), attempt(status="succeeded"))

    first, second = (shop.delete("/api/stripe/connect") for _ in range(2))

    assert (first.status_code, first.json()) == (200, NOT_SET_UP)
    assert second.json() == NOT_SET_UP
    assert link(db) == (ACCOUNT, 0, "not_connected")
    assert stripe.calls == []


@pytest.mark.parametrize("status", ["creating", "open", "failed"])
def test_a_live_payment_blocks_disconnecting(
    open_shop: Callable[..., TestClient], db: Database, stripe: FakeStripe, status: str
) -> None:
    shop, other = (
        open_shop(**READY),
        open_shop(id="two", **READY | {"stripe_account_id": "acct_two"}),
    )
    save(db, order(), attempt(status=status))

    assert failure(shop.delete("/api/stripe/connect")) == (409, "PAYMENTS_PENDING")
    assert link(db) == (ACCOUNT, 1, "ready")
    assert other.delete("/api/stripe/connect").status_code == 200


@pytest.mark.parametrize("method", ["POST", "DELETE"])
def test_the_demo_shop_cannot_change_its_connection(
    open_shop: Callable[..., TestClient], db: Database, stripe: FakeStripe, method: str
) -> None:
    demo = open_shop(is_demo=1, **READY)

    assert failure(demo.request(method, "/api/stripe/connect")) == (403, "DEMO_LOCKED")
    assert link(db) == (ACCOUNT, 1, "ready")
    assert stripe.calls == []


def test_the_demo_shop_uses_the_configured_account(
    client: TestClient, app: FastAPI, db: Database, stripe: FakeStripe
) -> None:
    async def demo_settings() -> Settings:
        return stripe_settings(ip_hash_key="fake", demo_stripe_account_id=ACCOUNT)

    app.dependency_overrides[get_settings] = demo_settings
    stripe.add_account()
    headers = {"CF-Connecting-IP": "203.0.113.7"}

    assert client.post("/api/auth/demo", headers=headers).status_code == 200
    assert link(db, "demo") == (ACCOUNT, 1, "incomplete")
    assert client.get("/api/settings/payments").json()["stripe_status"] == "ready"
    client.post("/api/auth/demo", headers=headers)
    assert link(db, "demo") == (ACCOUNT, 1, "ready")
