from collections.abc import Callable
from typing import Any

import httpx2
import pytest
from fake_google import CLIENT_ID, CLIENT_SECRET, FakeGoogle
from fake_mailjet import API_KEY, SECRET_KEY, FakeMailjet
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.clients import http
from app.clients.mailjet import SEND_URL
from app.config import Settings
from app.dependencies import get_settings

ORIGIN = "https://pos.example.test"
ADDRESS = "owner@example.test"


@pytest.fixture
def google() -> FakeGoogle:
    return FakeGoogle()


@pytest.fixture
def mailjet(google: FakeGoogle, monkeypatch: pytest.MonkeyPatch) -> FakeMailjet:
    mailjet = FakeMailjet()

    async def send(method: str, url: str, **options: Any) -> httpx2.Response:
        service = mailjet if url == SEND_URL else google
        return await service.send(method, url, **options)

    monkeypatch.setattr(http, "send", send)
    return mailjet


@pytest.fixture
def sign_in(app: FastAPI, google: FakeGoogle, mailjet: FakeMailjet) -> Callable[..., TestClient]:
    def sign_in(environment: str = "production", **values: Any) -> TestClient:
        defaults = {
            "google_client_id": CLIENT_ID,
            "google_client_secret": CLIENT_SECRET,
            "sender_address": "invoices@example.test",
            "welcome_sender_address": "welcome@example.test",
            "mailjet_api_key": API_KEY,
            "mailjet_secret_key": SECRET_KEY,
        }

        async def test_settings() -> Settings:
            return Settings(environment=environment, app_origin=ORIGIN, **defaults | values)

        app.dependency_overrides[get_settings] = test_settings
        client = TestClient(app, base_url=ORIGIN, follow_redirects=False)
        google.claims.pop("nonce", None)
        state = google.approve(client.get("/api/auth/google/login").headers["location"])
        response = client.get(
            "/api/auth/google/callback", params={"code": "fake-code", "state": state}
        )
        assert response.headers["location"] == f"{ORIGIN}/"
        assert client.get("/api/me").status_code == 200
        return client

    return sign_in


def test_a_new_owner_gets_a_welcome_email(
    sign_in: Callable[..., TestClient], mailjet: FakeMailjet
) -> None:
    sign_in()

    [message] = mailjet.messages
    text, html = message.pop("TextPart"), message.pop("HTMLPart")
    assert message == {
        "From": {"Email": "welcome@example.test", "Name": "Simple POS"},
        "To": [{"Email": ADDRESS}],
        "Subject": "Welcome to Simple POS",
        "TrackClicks": "disabled",
        "TrackOpens": "disabled",
    }
    assert text.endswith(f"Open Simple POS:\n{ORIGIN}\n")
    assert f'<a href="{ORIGIN}"' in html
    for part in (text, html):
        assert "Change your shop name in Settings." in part


def test_later_logins_send_nothing(
    sign_in: Callable[..., TestClient], google: FakeGoogle, mailjet: FakeMailjet
) -> None:
    sign_in()
    google.claims["email"] = "renamed@example.test"
    sign_in()

    assert len(mailjet.messages) == 1


def test_signing_up_again_after_deleting_the_account_sends_another(
    sign_in: Callable[..., TestClient], mailjet: FakeMailjet
) -> None:
    client = sign_in()
    deleted = client.request(
        "DELETE", "/api/me", json={"confirm": "DELETE"}, headers={"Origin": ORIGIN}
    )
    assert deleted.status_code == 204

    sign_in()

    assert len(mailjet.messages) == 2


@pytest.mark.parametrize(
    ("values", "status", "failure", "logged"),
    [
        ({}, 500, None, "returned 500"),
        ({}, 200, http.ConnectionFailed("ReadTimeout"), "did not complete: ReadTimeout"),
        ({"mailjet_api_key": None}, 200, None, "MAILJET_API_KEY"),
        ({"welcome_sender_address": None}, 200, None, "the sender address is missing"),
    ],
)
def test_a_failed_send_does_not_stop_the_login(
    sign_in: Callable[..., TestClient],
    mailjet: FakeMailjet,
    caplog: pytest.LogCaptureFixture,
    values: dict[str, Any],
    status: int,
    failure: Exception | None,
    logged: str,
) -> None:
    mailjet.status, mailjet.failure = status, failure

    sign_in(**values)

    assert "Welcome email failed: " in caplog.text
    assert logged in caplog.text
    assert ADDRESS not in caplog.text
    assert len(mailjet.requests) <= 1


def test_staging_emails_only_allowed_addresses(
    sign_in: Callable[..., TestClient], google: FakeGoogle, mailjet: FakeMailjet
) -> None:
    sign_in("staging", email_allowlist="other@example.test")
    assert mailjet.requests == []

    google.claims |= {"sub": "google-sub-2", "email": "other@example.test"}
    sign_in("staging", email_allowlist="other@example.test")

    assert [message["Subject"] for message in mailjet.messages] == [
        "[Staging] Welcome to Simple POS"
    ]


def test_local_sends_nothing(
    app: FastAPI,
    sign_in: Callable[..., TestClient],
    mailjet: FakeMailjet,
    caplog: pytest.LogCaptureFixture,
) -> None:
    sign_in("local")

    assert mailjet.requests == []
    assert "An email was requested" in caplog.text
