import asyncio
from collections.abc import Callable
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.db.database import Database, Result, Row, Statement
from app.dependencies import get_db

NEW_SHOP = {
    "shop_name": "Kopi Shop",
    "shop_address": None,
    "gst_registered": False,
    "gst_reg_no": None,
    "gst_rate_bp": 900,
    "max_discount_percent": 20,
}
GST_SHOP = {
    "shop_name": "Kopi Corner",
    "shop_address": "1 Test Street",
    "gst_registered": True,
    "gst_reg_no": "M0-0000000-0",
    "gst_rate_bp": 850,
    "max_discount_percent": 35,
}

type OpenShop = Callable[..., TestClient]


def read(client: TestClient) -> dict[str, Any]:
    response = client.get("/api/settings")
    assert response.status_code == 200, response.text
    return response.json()


def assert_refused(response: Any, status: int, code: str, message: str | None = None) -> None:
    assert response.status_code == status, response.text
    error = response.json()["error"]
    assert error["code"] == code
    if message:
        assert error["message"] == message


def saved_owner(db: Database, owner_id: str = "owner") -> Row | None:
    return asyncio.run(db.fetch_one(Statement("SELECT * FROM owners WHERE id = ?", (owner_id,))))


def test_a_new_shop_has_the_default_settings(signed_in: TestClient) -> None:
    assert read(signed_in) == NEW_SHOP


def test_every_setting_can_be_changed_at_once(signed_in: TestClient) -> None:
    response = signed_in.patch("/api/settings", json=GST_SHOP)

    assert response.status_code == 200, response.text
    assert response.json() == read(signed_in) == GST_SHOP
    assert signed_in.get("/api/me").json()["shop"] == {
        "id": "owner",
        "role": "owner",
        "shop_name": "Kopi Corner",
        "is_demo": False,
        "gst_registered": True,
        "max_discount_percent": 35,
    }


@pytest.mark.parametrize(
    "changes",
    [
        {"shop_name": "Teh Corner"},
        {"shop_address": "2 Test Street"},
        {"gst_registered": False},
        {"gst_reg_no": "M0-0000000-1"},
        {"gst_rate_bp": 0},
        {"max_discount_percent": 0},
        {},
    ],
    ids=lambda changes: next(iter(changes), "nothing"),
)
def test_only_the_sent_fields_change(
    open_shop: OpenShop, db: Database, changes: dict[str, Any]
) -> None:
    client = open_shop(**GST_SHOP)
    before = saved_owner(db)

    response = client.patch("/api/settings", json=changes)

    assert response.status_code == 200, response.text
    assert response.json() == GST_SHOP | changes
    assert saved_owner(db) == before | changes


def test_null_clears_the_address_and_gst_number(open_shop: OpenShop) -> None:
    client = open_shop(**GST_SHOP | {"gst_registered": False})
    cleared = {"shop_address": None, "gst_reg_no": None}

    response = client.patch("/api/settings", json=cleared)

    assert response.status_code == 200, response.text
    assert read(client) == GST_SHOP | {"gst_registered": False} | cleared


def test_leaving_gst_can_clear_its_details_in_the_same_request(open_shop: OpenShop) -> None:
    client = open_shop(**GST_SHOP)
    changes = {"gst_registered": False, "shop_address": None, "gst_reg_no": None}

    assert client.patch("/api/settings", json=changes).status_code == 200
    assert read(client) == GST_SHOP | changes


@pytest.mark.parametrize(
    ("saved", "changes", "missing"),
    [
        ({}, {"gst_registered": True}, "an address and a GST number"),
        ({"shop_address": "1 Test Street"}, {"gst_registered": True}, "a GST number"),
        ({"gst_reg_no": "M0"}, {"gst_registered": True}, "an address"),
        ({}, {"gst_registered": True, "gst_reg_no": "M0"}, "an address"),
        (GST_SHOP, {"shop_address": None}, "an address"),
        (GST_SHOP, {"gst_reg_no": None}, "a GST number"),
    ],
)
def test_a_gst_registered_shop_needs_an_address_and_gst_number(
    open_shop: OpenShop, saved: dict[str, Any], changes: dict[str, Any], missing: str
) -> None:
    client = open_shop(**saved)
    before = read(client)

    response = client.patch("/api/settings", json=changes | {"shop_name": "Not saved"})

    assert_refused(response, 422, "VALIDATION", f"A GST-registered shop needs {missing}.")
    assert read(client) == before


def test_saved_details_count_when_registering_for_gst(open_shop: OpenShop) -> None:
    client = open_shop(shop_address="1 Test Street")

    response = client.patch("/api/settings", json={"gst_registered": True, "gst_reg_no": "M0"})

    assert response.status_code == 200, response.text
    assert response.json()["shop_address"] == "1 Test Street"


class SecondUpdate(Database):
    """Clears the address just before each write, as another request could."""

    async def batch(self, statements: Any) -> list[Result]:
        await super().batch([Statement("UPDATE owners SET shop_address = NULL")])
        return await super().batch(statements)


def test_two_updates_at_once_cannot_break_the_gst_rule(
    app: FastAPI, open_shop: OpenShop, db: Database
) -> None:
    client = open_shop(shop_address="1 Test Street", gst_reg_no="M0")

    async def racing_db() -> Database:
        return SecondUpdate(db._binding)

    app.dependency_overrides[get_db] = racing_db
    response = client.patch("/api/settings", json={"gst_registered": True})

    message = "A GST-registered shop needs an address and a GST number."
    assert_refused(response, 422, "VALIDATION", message)
    assert read(client)["gst_registered"] is False


@pytest.mark.parametrize(
    "body",
    [
        {"shop_name": None},
        {"shop_name": "  "},
        {"shop_name": "a" * 101},
        {"shop_address": ""},
        {"shop_address": "a" * 201},
        {"gst_reg_no": "a" * 21},
        {"gst_registered": None},
        {"gst_rate_bp": 10_001},
        {"gst_rate_bp": 9.0},
        {"max_discount_percent": 101},
        {"max_discount_percent": -1},
        {"is_demo": True},
        {"stripe_status": "ready"},
    ],
)
def test_bad_values_are_refused(signed_in: TestClient, body: dict[str, Any]) -> None:
    assert_refused(signed_in.patch("/api/settings", json=body), 422, "VALIDATION")
    assert read(signed_in) == NEW_SHOP


def test_the_demo_shop_can_read_but_not_change_its_settings(open_shop: OpenShop) -> None:
    client = open_shop(**GST_SHOP, is_demo=1, google_sub=None)

    assert read(client) == GST_SHOP
    assert_refused(client.patch("/api/settings", json={"shop_name": "Mine"}), 403, "DEMO_LOCKED")
    assert read(client) == GST_SHOP


def test_another_shop_stays_the_same(open_shop: OpenShop, db: Database) -> None:
    first, second = open_shop(), open_shop(id="second", shop_name="Second Shop")
    before = saved_owner(db, "second")

    assert first.patch("/api/settings", json=GST_SHOP).status_code == 200

    assert saved_owner(db, "second") == before
    assert read(first) == GST_SHOP
    assert read(second) == NEW_SHOP | {"shop_name": "Second Shop"}


def test_settings_need_a_session(client: TestClient) -> None:
    origin = {"Origin": "http://localhost:5173"}

    assert_refused(client.get("/api/settings"), 401, "NOT_SIGNED_IN")
    assert_refused(client.patch("/api/settings", json={}, headers=origin), 401, "NOT_SIGNED_IN")


def test_a_change_from_another_origin_is_refused(signed_in: TestClient) -> None:
    response = signed_in.patch(
        "/api/settings", json={"shop_name": "Mine"}, headers={"Origin": "https://evil.test"}
    )

    assert_refused(response, 403, "BAD_ORIGIN")
    assert read(signed_in) == NEW_SHOP
