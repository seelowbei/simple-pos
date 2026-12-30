import asyncio
from collections.abc import Callable
from typing import Any

import pytest
from fake_stripe import ACCOUNT, READY, FakeStripe, refusal, stripe_settings
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.clients import http
from app.config import Settings
from app.db.database import Database, Param, Statement
from app.dependencies import get_settings

INCOMPLETE = READY | {"stripe_status": "incomplete"}
UNLINKED = READY | {"stripe_linked": 0, "stripe_status": "not_connected"}


def link(db: Database, owner_id: str = "owner") -> tuple:
    columns = "stripe_account_id, stripe_linked, stripe_status"
    statement = Statement(f"SELECT {columns} FROM owners WHERE id = ?", (owner_id,))
    return tuple(asyncio.run(db.fetch_one(statement)).values())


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
    assert settings == {"stripe_ready": linked, "paynow": None}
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

    assert (response.status_code, response.json()["stripe_ready"]) == (200, False)
    assert link(db) == (ACCOUNT, 1, "incomplete")


@pytest.mark.parametrize("saved", [READY, INCOMPLETE])
def test_other_shops_never_use_stripe(
    open_shop: Callable[..., TestClient], stripe: FakeStripe, saved: dict[str, Param]
) -> None:
    shop = open_shop(**saved | {"is_demo": 0})

    assert shop.get("/api/settings/payments").json()["stripe_ready"] is False
    assert stripe.calls == []


@pytest.mark.parametrize("method", ["POST", "DELETE"])
def test_no_shop_can_change_its_stripe_account(signed_in: TestClient, method: str) -> None:
    assert signed_in.request(method, "/api/stripe/connect").status_code == 404


def test_the_demo_shop_uses_the_configured_account(
    client: TestClient, app: FastAPI, db: Database, stripe: FakeStripe
) -> None:
    async def demo_settings() -> Settings:
        return stripe_settings(ip_hash_key="fake", demo_stripe_account_id=ACCOUNT)

    app.dependency_overrides[get_settings] = demo_settings
    stripe.add_account()
    headers = {"Origin": stripe_settings().app_origin, "CF-Connecting-IP": "203.0.113.7"}

    assert client.post("/api/auth/demo", headers=headers).status_code == 200
    assert link(db, "demo") == (ACCOUNT, 1, "incomplete")
    assert client.get("/api/settings/payments").json()["stripe_ready"] is True
    client.post("/api/auth/demo", headers=headers)
    assert link(db, "demo") == (ACCOUNT, 1, "ready")
