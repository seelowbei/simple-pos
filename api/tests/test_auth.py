import asyncio
import base64
import hashlib
import json
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import ANY

import pytest
from fake_google import CLIENT_ID, CLIENT_SECRET, FakeGoogle, google_settings
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.clients import http
from app.config import Settings
from app.db.database import Database, Row, Statement
from app.dependencies import CurrentOwner, get_settings
from app.domain.times import utc_text

ORIGIN = "http://localhost:5173"
FAILED = f"{ORIGIN}/login?error=google"


@pytest.fixture
def google(app: FastAPI, monkeypatch: pytest.MonkeyPatch) -> FakeGoogle:
    google = FakeGoogle()
    monkeypatch.setattr(http, "send", google.send)
    use_settings(app, google_settings())
    return google


def use_settings(app: FastAPI, settings: Settings) -> None:
    async def test_settings() -> Settings:
        return settings

    app.dependency_overrides[get_settings] = test_settings


def rows(db: Database, sql: str, *params: str) -> list[Row]:
    return asyncio.run(db.fetch_all(Statement(sql, params)))


def run(db: Database, sql: str, *params: str) -> None:
    asyncio.run(db.batch([Statement(sql, params)]))


def start(client: TestClient, google: FakeGoogle) -> str:
    response = client.get("/api/auth/google/login", follow_redirects=False)
    assert response.status_code == 302
    return google.approve(response.headers["location"])


def finish(client: TestClient, **params: str) -> Any:
    return client.get("/api/auth/google/callback", params=params, follow_redirects=False)


def sign_in(client: TestClient, google: FakeGoogle) -> Any:
    google.claims.pop("nonce", None)
    response = finish(client, code="fake-code", state=start(client, google))
    assert response.headers["location"] == f"{ORIGIN}/"
    return response


def assert_refused(response: Any, client: TestClient, db: Database) -> None:
    assert response.status_code == 302
    assert response.headers["location"] == FAILED
    assert "session" not in client.cookies
    assert rows(db, "SELECT * FROM owners") == []
    assert rows(db, "SELECT * FROM member_sessions") == []


def test_login_sends_the_user_to_google_with_pkce(client: TestClient, google: FakeGoogle) -> None:
    response = client.get("/api/auth/google/login", follow_redirects=False)

    google.approve(response.headers["location"])
    state, nonce, verifier = client.cookies["google_login"].split(".")
    digest = hashlib.sha256(verifier.encode()).digest()
    assert response.headers["location"].startswith("https://accounts.google.com/o/oauth2/v2/auth?")
    assert google.query == {
        "response_type": "code",
        "scope": "openid email",
        "client_id": CLIENT_ID,
        "redirect_uri": f"{ORIGIN}/api/auth/google/callback",
        "state": state,
        "nonce": nonce,
        "code_challenge": base64.urlsafe_b64encode(digest).rstrip(b"=").decode(),
        "code_challenge_method": "S256",
    }
    assert len({state, nonce, verifier}) == 3
    assert verifier not in response.headers["location"]
    assert "Max-Age=600" in response.headers["set-cookie"]
    assert response.headers["cache-control"] == "no-store"


def test_every_login_uses_new_values(client: TestClient, google: FakeGoogle) -> None:
    first = start(client, google)

    assert start(client, google) != first


def test_the_first_login_creates_a_shop_named_after_the_email(
    client: TestClient, google: FakeGoogle, db: Database
) -> None:
    verifier_cookie = start(client, google) and client.cookies["google_login"]
    response = finish(client, code="fake-code", state=google.query["state"])

    assert (response.status_code, response.headers["location"]) == (302, f"{ORIGIN}/")
    assert google.requests == [
        (
            "POST",
            "https://oauth2.googleapis.com/token",
            {
                "grant_type": "authorization_code",
                "code": "fake-code",
                "client_id": CLIENT_ID,
                "client_secret": CLIENT_SECRET,
                "redirect_uri": f"{ORIGIN}/api/auth/google/callback",
                "code_verifier": verifier_cookie.split(".")[2],
            },
        )
    ]
    assert "google_login" not in client.cookies
    assert client.get("/api/me").json() == {
        "email": "owner@example.test",
        "shop": {
            "id": ANY,
            "shop_name": "owner@example.test",
            "role": "owner",
            "is_demo": False,
            "gst_registered": False,
            "max_discount_percent": 20,
        },
        "shops": [{"id": ANY, "shop_name": "owner@example.test", "role": "owner"}],
        "invitations": [],
    }
    [owner] = rows(db, "SELECT * FROM owners")
    [user] = rows(db, "SELECT * FROM users")
    assert user == {
        "id": ANY,
        "google_sub": "google-sub-1",
        "email": "owner@example.test",
        "legal_accepted_at": owner["created_at"],
        "created_at": owner["created_at"],
    }
    assert (owner["google_sub"], owner["email"]) == ("google-sub-1", "owner@example.test")
    assert owner["legal_accepted_at"] == owner["created_at"]


def test_a_second_login_keeps_the_shop_and_its_name(
    client: TestClient, google: FakeGoogle, db: Database
) -> None:
    sign_in(client, google)
    [before] = rows(db, "SELECT * FROM owners")
    run(db, "UPDATE owners SET shop_name = ?", "Kopi Shop")
    before.pop("legal_accepted_at")
    google.claims["email"] = "renamed@example.test"

    sign_in(client, google)

    assert client.get("/api/me").json()["shop"]["shop_name"] == "Kopi Shop"
    changed = {"shop_name": "Kopi Shop", "email": "renamed@example.test"}
    [after] = rows(db, "SELECT * FROM owners")
    after.pop("legal_accepted_at")
    assert after == before | changed


def test_every_login_records_when_the_owner_agreed_to_the_terms(
    client: TestClient, google: FakeGoogle, db: Database
) -> None:
    sign_in(client, google)
    old = "2026-01-01T00:00:00Z"
    run(db, "UPDATE owners SET created_at = ?, legal_accepted_at = NULL", old)
    before = utc_text(datetime.now(UTC))

    sign_in(client, google)

    [owner] = rows(db, "SELECT * FROM owners")
    assert owner["created_at"] == old
    assert before <= owner["legal_accepted_at"] <= utc_text(datetime.now(UTC))


def test_the_same_email_with_another_google_id_is_another_shop(
    client: TestClient, google: FakeGoogle, db: Database
) -> None:
    sign_in(client, google)
    google.claims["sub"] = "google-sub-2"
    sign_in(client, google)

    assert len(rows(db, "SELECT * FROM owners")) == 2


def test_a_very_long_email_fits_the_shop_name_limit(client: TestClient, google: FakeGoogle) -> None:
    google.claims["email"] = "a" * 150 + "@example.test"
    sign_in(client, google)

    assert client.get("/api/me").json()["shop"]["shop_name"] == "a" * 100


def test_only_a_hash_of_the_session_id_is_stored_for_14_days(
    client: TestClient, google: FakeGoogle, db: Database
) -> None:
    response = sign_in(client, google)

    session_id = client.cookies["session"]
    [session] = rows(db, "SELECT * FROM member_sessions")
    lifetime = datetime.fromisoformat(session["expires_at"]) - datetime.now(UTC)
    assert len(session_id) == 43
    assert session["id_hash"] == hashlib.sha256(session_id.encode()).hexdigest()
    assert timedelta(days=13, hours=23) < lifetime <= timedelta(days=14)
    assert f"Max-Age={14 * 24 * 3600}" in response.headers["set-cookie"]


@pytest.mark.parametrize("environment", ["staging", "production"])
def test_deployed_cookies_are_secure_and_host_only(
    app: FastAPI, google: FakeGoogle, environment: str
) -> None:
    origin = "https://pos.example.test"
    use_settings(app, google_settings(environment, origin))
    client = TestClient(app, base_url=origin)

    state = start(client, google)
    response = finish(client, code="fake-code", state=state)
    logout = client.post("/api/auth/logout", headers={"Origin": origin})

    session, login = sorted(response.headers.get_list("set-cookie"), key=len, reverse=True)
    assert session.startswith("__Host-session=")
    assert login.startswith('__Host-google_login="";')
    for cookie in (session, login, logout.headers["set-cookie"]):
        for attribute in ("HttpOnly", "Path=/", "SameSite=lax", "Secure"):
            assert attribute in cookie
        assert "Domain" not in cookie
    assert logout.status_code == 204


def test_local_cookies_work_over_http(client: TestClient, google: FakeGoogle) -> None:
    response = sign_in(client, google)

    session = next(c for c in response.headers.get_list("set-cookie") if c.startswith("session="))
    assert "HttpOnly" in session
    assert "Secure" not in session


@pytest.mark.parametrize("state", [None, "", "other", "é"])
def test_a_wrong_state_is_refused_without_calling_google(
    client: TestClient, google: FakeGoogle, db: Database, state: str | None
) -> None:
    start(client, google)

    response = finish(client, code="fake-code", **({} if state is None else {"state": state}))

    assert_refused(response, client, db)
    assert google.requests == []
    assert "google_login" not in client.cookies


@pytest.mark.parametrize("cookie", [None, "", "..", "state", "state.nonce", "state..verifier"])
def test_a_missing_or_broken_login_cookie_is_refused(
    client: TestClient, google: FakeGoogle, db: Database, cookie: str | None
) -> None:
    if cookie is not None:
        client.cookies.set("google_login", cookie)

    assert_refused(finish(client, code="fake-code", state="state"), client, db)
    assert google.requests == []


def test_a_login_cannot_be_finished_twice(client: TestClient, google: FakeGoogle) -> None:
    state = start(client, google)
    finish(client, code="fake-code", state=state)

    assert finish(client, code="fake-code", state=state).headers["location"] == FAILED
    assert len(google.requests) == 1


def test_a_cancelled_login_returns_to_the_login_page(
    client: TestClient, google: FakeGoogle, db: Database
) -> None:
    state = start(client, google)

    assert_refused(finish(client, error="access_denied", state=state), client, db)
    assert google.requests == []


@pytest.mark.parametrize(
    ("claim", "value"),
    [
        ("iss", "https://accounts.example.test"),
        ("iss", None),
        ("aud", "another-app"),
        ("aud", [CLIENT_ID]),
        ("exp", 1),
        ("exp", None),
        ("exp", "9999999999"),
        ("nonce", "other"),
        ("nonce", None),
        ("sub", ""),
        ("sub", None),
        ("email", ""),
        ("email", None),
        ("email_verified", False),
        ("email_verified", "false"),
        ("email_verified", None),
    ],
)
def test_an_id_token_that_fails_a_check_is_refused(
    client: TestClient, google: FakeGoogle, db: Database, claim: str, value: Any
) -> None:
    state = start(client, google)
    google.claims[claim] = value

    assert_refused(finish(client, code="fake-code", state=state), client, db)


@pytest.mark.parametrize("status", [400, 401, 500])
def test_a_failed_token_exchange_is_refused(
    client: TestClient, google: FakeGoogle, db: Database, status: int
) -> None:
    google.status = status

    assert_refused(finish(client, code="fake-code", state=start(client, google)), client, db)


@pytest.mark.parametrize(
    "body",
    [
        {},
        [],
        {"id_token": None},
        {"id_token": "one-part"},
        {"id_token": "a.b.c"},
        {"id_token": "a.W10.c"},
        {"id_token": "a.é.c"},
    ],
)
def test_an_unreadable_token_response_is_refused(
    client: TestClient, google: FakeGoogle, db: Database, body: Any
) -> None:
    google.body = body

    assert_refused(finish(client, code="fake-code", state=start(client, google)), client, db)


def test_no_answer_from_google_is_refused(
    client: TestClient, google: FakeGoogle, db: Database
) -> None:
    google.failure = http.ConnectionFailed("ConnectTimeout")

    assert_refused(finish(client, code="fake-code", state=start(client, google)), client, db)


def test_missing_google_settings_only_stop_the_login(
    app: FastAPI, client: TestClient, google: FakeGoogle
) -> None:
    use_settings(app, Settings(environment="local", app_origin=ORIGIN))

    response = client.get("/api/auth/google/login", follow_redirects=False)

    assert (response.status_code, response.headers["location"]) == (302, FAILED)
    assert client.get("/api/health").status_code == 200


def test_logs_hold_no_codes_tokens_or_emails(
    client: TestClient, google: FakeGoogle, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("INFO", logger="app")
    sign_in(client, google)
    session_id = client.cookies["session"]
    google.claims |= {"email_verified": False, "email": "private@example.test"}
    google.claims.pop("nonce")
    state = start(client, google)
    cookie = client.cookies["google_login"]
    finish(client, code="fake-code", state=state)

    assert "Google login failed: the ID token failed the email_verified check" in caplog.text
    app_logs = " ".join(r.getMessage() for r in caplog.records if r.name.startswith("app"))
    for value in ("fake-code", "example.test", CLIENT_SECRET, session_id, *cookie.split(".")):
        assert value not in app_logs


@pytest.mark.parametrize("cookie", [None, "", "unknown", "é"])
def test_me_needs_a_session(client: TestClient, google: FakeGoogle, cookie: str | None) -> None:
    headers = {} if cookie is None else {"Cookie": f"session={cookie}".encode()}

    response = client.get("/api/me", headers=headers)

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "NOT_SIGNED_IN"


def test_an_expired_session_is_refused(
    client: TestClient, google: FakeGoogle, db: Database
) -> None:
    sign_in(client, google)
    now = datetime.now(UTC)

    run(db, "UPDATE member_sessions SET expires_at = ?", utc_text(now + timedelta(minutes=1)))
    assert client.get("/api/me").status_code == 200

    run(db, "UPDATE member_sessions SET expires_at = ?", utc_text(now - timedelta(seconds=1)))
    assert client.get("/api/me").status_code == 401
    assert client.post("/api/auth/logout", headers={"Origin": ORIGIN}).status_code == 401


def test_each_session_sees_only_its_own_shop(
    app: FastAPI, client: TestClient, google: FakeGoogle
) -> None:
    sign_in(client, google)
    google.claims |= {"sub": "google-sub-2", "email": "second@example.test"}
    second = TestClient(app)
    sign_in(second, google)

    assert client.get("/api/me").json()["shop"]["shop_name"] == "owner@example.test"
    assert second.get("/api/me").json()["shop"]["shop_name"] == "second@example.test"


def test_logout_ends_only_this_session(
    app: FastAPI, client: TestClient, google: FakeGoogle, db: Database
) -> None:
    sign_in(client, google)
    session_id = client.cookies["session"]
    other_device = TestClient(app)
    sign_in(other_device, google)

    response = client.post("/api/auth/logout", headers={"Origin": ORIGIN})

    assert (response.status_code, response.content) == (204, b"")
    assert "session" not in client.cookies
    assert len(rows(db, "SELECT * FROM member_sessions")) == 1
    reused = client.get("/api/me", headers={"Cookie": f"session={session_id}"})
    assert reused.status_code == 401
    assert other_device.get("/api/me").status_code == 200


@pytest.mark.parametrize(
    "origin",
    [
        None,
        "null",
        "http://localhost:8787",
        "https://localhost:5173",
        "http://localhost:5173.example.test",
        "http://localhost:5173/",
    ],
)
def test_a_change_from_another_origin_is_refused(
    client: TestClient, google: FakeGoogle, origin: str | None
) -> None:
    sign_in(client, google)

    response = client.post("/api/auth/logout", headers={"Origin": origin} if origin else {})

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "BAD_ORIGIN"
    assert client.get("/api/me").status_code == 200


@pytest.mark.parametrize("method", ["POST", "PUT", "PATCH", "DELETE"])
def test_the_current_owner_dependency_checks_the_origin_of_every_change(
    app: FastAPI, client: TestClient, google: FakeGoogle, method: str
) -> None:
    @app.api_route("/api/test/owner", methods=["GET", method])
    async def show_owner(owner: CurrentOwner) -> str:
        return owner.shop_name

    sign_in(client, google)

    assert client.get("/api/test/owner").json() == "owner@example.test"
    assert client.request(method, "/api/test/owner").status_code == 403
    allowed = client.request(method, "/api/test/owner", headers={"Origin": ORIGIN})
    assert allowed.json() == "owner@example.test"


def test_the_shop_response_has_no_private_fields(client: TestClient, google: FakeGoogle) -> None:
    sign_in(client, google)

    assert "google-sub-1" not in json.dumps(client.get("/api/me").json())
