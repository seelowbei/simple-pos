import asyncio
import hashlib
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from rows import owner

from app.config import Settings
from app.db.database import Database, Row, Statement
from app.dependencies import get_settings

ORIGIN = "http://localhost:5173"
IP = "203.0.113.7"


def demo_visitor(shop_name: str = "Demo shop", role: str = "owner") -> dict[str, Any]:
    summary = {"id": "demo", "shop_name": shop_name, "role": role}
    details = {"is_demo": True, "gst_registered": True, "max_discount_percent": 20}
    return {"email": None, "shop": summary | details, "shops": [summary], "invitations": []}


def use_settings(app: FastAPI, **values: Any) -> None:
    settings = Settings(**{"environment": "local", "app_origin": ORIGIN} | values)

    async def test_settings() -> Settings:
        return settings

    app.dependency_overrides[get_settings] = test_settings


@pytest.fixture(autouse=True)
def hash_key(app: FastAPI) -> None:
    use_settings(app, ip_hash_key="fake-key")


def rows(db: Database, table: str) -> list[Row]:
    return asyncio.run(db.fetch_all(Statement(f"SELECT * FROM {table}")))


def run(db: Database, *statements: Statement) -> None:
    asyncio.run(db.batch(statements))


def start(
    client: TestClient,
    ip: str | None = IP,
    body: dict[str, Any] | None = None,
    origin: str = ORIGIN,
) -> Any:
    headers = {"Origin": origin} | ({"CF-Connecting-IP": ip} if ip else {})
    return client.post("/api/auth/demo", headers=headers, json=body)


@pytest.mark.parametrize("origin", [None, "https://other.example.test"])
def test_another_site_cannot_start_a_demo_session(
    client: TestClient, db: Database, origin: str | None
) -> None:
    headers = {"CF-Connecting-IP": IP} | ({"Origin": origin} if origin else {})

    response = client.post("/api/auth/demo", headers=headers)

    assert (response.status_code, response.json()["error"]["code"]) == (403, "BAD_ORIGIN")
    assert "set-cookie" not in response.headers
    assert rows(db, "owners") == rows(db, "usage_counters") == []


def test_the_first_sign_in_creates_the_demo_shop(client: TestClient, db: Database) -> None:
    response = start(client)

    assert (response.status_code, response.json()) == (200, demo_visitor())
    assert client.get("/api/me").json() == demo_visitor()
    [shop] = rows(db, "owners")
    assert (shop["id"], shop["is_demo"], shop["google_sub"], shop["email"]) == (
        "demo",
        1,
        None,
        None,
    )
    assert (shop["gst_reg_no"], shop["shop_address"]) == (
        "M0-0000000-0",
        "1 Example Lane, Singapore 000001",
    )


@pytest.mark.parametrize(
    ("body", "role"),
    [
        (None, "owner"),
        ({}, "owner"),
        ({"role": "owner"}, "owner"),
        ({"role": "cashier"}, "cashier"),
    ],
)
def test_a_visitor_can_choose_a_role(
    client: TestClient, db: Database, body: dict[str, Any] | None, role: str
) -> None:
    response = start(client, body=body)

    assert (response.status_code, response.json()) == (200, demo_visitor(role=role))
    assert client.get("/api/me").json() == demo_visitor(role=role)
    assert [session["demo_role"] for session in rows(db, "member_sessions")] == [role]
    assert client.get("/api/items").status_code == 200
    assert client.get("/api/orders").status_code == (200 if role == "owner" else 403)


@pytest.mark.parametrize("body", [{"role": "admin"}, {"role": None}, {"shop_id": "other"}])
def test_other_roles_and_fields_are_refused(
    client: TestClient, db: Database, body: dict[str, Any]
) -> None:
    response = start(client, body=body)

    assert (response.status_code, response.json()["error"]["code"]) == (422, "VALIDATION")
    assert rows(db, "member_sessions") == []


def test_both_roles_count_towards_the_same_limit(client: TestClient, db: Database) -> None:
    start(client)
    start(client, body={"role": "cashier"})

    assert [row["count"] for row in rows(db, "usage_counters")] == [2]


def test_the_first_sign_in_adds_the_seed_data_and_a_later_one_keeps_changes(
    client: TestClient, db: Database
) -> None:
    start(client)
    assert len(rows(db, "items")) > 0 and len(rows(db, "orders")) > 0
    run(db, Statement("UPDATE items SET name = 'Changed'"))
    changed = {name: rows(db, name) for name in ("items", "promo_codes", "orders")}

    start(client)

    assert {name: rows(db, name) for name in changed} == changed


def test_a_later_sign_in_keeps_the_shop_and_earlier_sessions(
    app: FastAPI, client: TestClient, db: Database
) -> None:
    start(client)
    run(db, Statement("UPDATE owners SET shop_name = 'Renamed', next_order_no = 9"))
    [before] = rows(db, "owners")
    second = TestClient(app)

    response = start(second)

    assert response.json() == demo_visitor("Renamed")
    assert rows(db, "owners") == [before]
    assert client.cookies["session"] != second.cookies["session"]
    assert client.get("/api/me").status_code == second.get("/api/me").status_code == 200


def test_the_session_lasts_24_hours_and_only_its_hash_is_stored(
    client: TestClient, db: Database
) -> None:
    response = start(client)

    session_id = client.cookies["session"]
    [session] = rows(db, "member_sessions")
    lifetime = datetime.fromisoformat(session["expires_at"]) - datetime.now(UTC)
    assert (session["user_id"], session["shop_id"], session["demo_role"]) == (None, "demo", "owner")
    assert session["id_hash"] == hashlib.sha256(session_id.encode()).hexdigest()
    assert timedelta(hours=23, minutes=59) < lifetime <= timedelta(hours=24)
    cookie = response.headers["set-cookie"]
    for attribute in ("Max-Age=86400", "HttpOnly", "Path=/", "SameSite=lax"):
        assert attribute in cookie
    assert "Secure" not in cookie


def test_the_deployed_cookie_is_secure_and_host_only(app: FastAPI) -> None:
    origin = "https://pos.example.test"
    use_settings(app, environment="staging", app_origin=origin, ip_hash_key="fake-key")

    cookie = start(TestClient(app, base_url=origin), origin=origin).headers["set-cookie"]

    assert cookie.startswith("__Host-session=")
    assert "Secure" in cookie
    assert "Domain" not in cookie


def test_other_shops_and_their_sessions_are_unaffected(
    client: TestClient, signed_in: TestClient, db: Database
) -> None:
    [shop], [session] = rows(db, "owners"), rows(db, "member_sessions")

    start(client)

    assert shop in rows(db, "owners")
    assert session in rows(db, "member_sessions")
    assert signed_in.get("/api/me").json()["shop"]["shop_name"] == "Kopi Shop"


def test_each_address_can_sign_in_50_times_a_day(client: TestClient, db: Database) -> None:
    for _ in range(50):
        assert start(client).status_code == 200
    client.cookies.clear()

    refused = start(client)

    assert refused.status_code == 429
    assert refused.json()["error"]["code"] == "LIMIT_REACHED"
    assert "set-cookie" not in refused.headers
    assert len(rows(db, "member_sessions")) == 50
    assert start(client, "203.0.113.8").status_code == 200
    assert start(client, "2001:db8::7").status_code == 200
    assert sorted(row["count"] for row in rows(db, "usage_counters")) == [1, 1, 50]


def test_one_ipv6_network_shares_the_limit(client: TestClient, db: Database) -> None:
    for number in range(50):
        assert start(client, f"2001:db8:1:2::{number:x}").status_code == 200

    assert start(client, "2001:db8:1:2:aaaa:bbbb:cccc:dddd").status_code == 429
    assert start(client, "2001:db8:1:3::1").status_code == 200
    assert sorted(row["count"] for row in rows(db, "usage_counters")) == [1, 50]


def test_the_limit_starts_again_the_next_day(client: TestClient, db: Database) -> None:
    start(client)
    run(db, Statement("UPDATE usage_counters SET day = '2026-01-01', count = 50"))

    assert start(client).status_code == 200


def test_the_address_is_stored_only_as_a_keyed_hash(
    app: FastAPI, client: TestClient, db: Database
) -> None:
    start(client)
    [first] = rows(db, "usage_counters")
    use_settings(app, ip_hash_key="another-key")
    start(client)

    keys = {row["key"] for row in rows(db, "usage_counters")}
    assert len(keys) == 2
    assert first["key"].startswith("demo-sign-in:")
    assert hashlib.sha256(IP.encode()).hexdigest() not in first["key"]
    for table in ("owners", "member_sessions", "usage_counters"):
        assert IP not in str(rows(db, table))


@pytest.mark.parametrize(
    ("key", "ip", "reason"),
    [
        (None, IP, "IP_HASH_KEY is not set"),
        ("fake-key", None, "no client IP address"),
        ("fake-key", "unknown", "could not be read"),
    ],
)
def test_a_sign_in_that_cannot_be_counted_is_refused(
    app: FastAPI,
    client: TestClient,
    db: Database,
    caplog: pytest.LogCaptureFixture,
    key: str | None,
    ip: str | None,
    reason: str,
) -> None:
    use_settings(app, ip_hash_key=key)

    response = start(client, ip)

    assert response.status_code == 500
    assert response.json()["error"]["code"] == "INTERNAL_ERROR"
    assert "session" not in client.cookies
    assert reason in caplog.text
    for table in ("owners", "member_sessions", "usage_counters"):
        assert rows(db, table) == []


def test_logs_hold_no_address_key_or_session(
    app: FastAPI, client: TestClient, db: Database, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("DEBUG")
    start(client)
    session_id = client.cookies["session"]
    run(db, Statement("UPDATE usage_counters SET count = 50"))
    assert start(client).status_code == 429
    use_settings(app)
    assert start(client).status_code == 500

    for value in (IP, "fake-key", session_id):
        assert value not in caplog.text


def test_an_existing_shop_with_the_same_name_is_not_used(client: TestClient, db: Database) -> None:
    run(db, owner(shop_name="Demo shop"))

    assert start(client).json() == demo_visitor()
    assert len(rows(db, "owners")) == 2
