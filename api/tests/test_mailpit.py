import asyncio
from typing import Any

import httpx2
import pytest

from app.clients import http
from app.clients.mailjet import Mailjet
from app.config import Settings
from app.domain.email import EmailContent
from app.services import emails

URL = "http://localhost:8025"
ADDRESS = "customer@example.test"
CONTENT = EmailContent("Kopi Shop via Simple POS", "Hello", "Text", "<p>HTML</p>")


class FakeMailpit:
    def __init__(self) -> None:
        self.requests: list[tuple[str, str, dict[str, Any]]] = []
        self.status = 200
        self.failure: Exception | None = None

    async def send(self, method: str, url: str, *, json: dict[str, Any]) -> httpx2.Response:
        self.requests.append((method, url, json))
        if self.failure:
            raise self.failure
        return httpx2.Response(self.status, json={"ID": "fake"})


@pytest.fixture
def mailpit(monkeypatch: pytest.MonkeyPatch) -> FakeMailpit:
    mailpit = FakeMailpit()
    monkeypatch.setattr(http, "send", mailpit.send)
    return mailpit


def send(url: str | None = URL) -> None:
    settings = Settings(environment="local", app_origin="http://localhost:5173", mailpit_url=url)
    asyncio.run(emails.send(settings, Mailjet(settings), None, ADDRESS, CONTENT))


def test_local_emails_go_to_mailpit(mailpit: FakeMailpit) -> None:
    send()

    assert mailpit.requests == [
        (
            "POST",
            "http://localhost:8025/api/v1/send",
            {
                "From": {"Email": "local@example.test", "Name": "Kopi Shop via Simple POS"},
                "To": [{"Email": ADDRESS}],
                "Subject": "Hello",
                "Text": "Text",
                "HTML": "<p>HTML</p>",
            },
        )
    ]


def test_without_mailpit_the_request_is_only_logged(
    mailpit: FakeMailpit, caplog: pytest.LogCaptureFixture
) -> None:
    send(url=None)

    assert mailpit.requests == []
    assert "MAILPIT_URL is not set" in caplog.text


@pytest.mark.parametrize(
    ("status", "failure", "logged"),
    [
        (400, None, "returned 400"),
        (200, http.ConnectionFailed("ConnectError"), "did not complete: ConnectError"),
    ],
)
def test_a_mailpit_failure_is_only_logged(
    mailpit: FakeMailpit,
    caplog: pytest.LogCaptureFixture,
    status: int,
    failure: Exception | None,
    logged: str,
) -> None:
    mailpit.status, mailpit.failure = status, failure

    send()

    assert logged in caplog.text
    assert ADDRESS not in caplog.text
