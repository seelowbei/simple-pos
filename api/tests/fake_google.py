"""Stands in for Google's token endpoint. Tests replace `http.send` with `FakeGoogle.send`."""

import base64
import json
import time
from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx2

from app.config import Settings

CLIENT_ID = "fake-google-id"
CLIENT_SECRET = "fake-google-secret"


def google_settings(environment: str = "local", origin: str = "http://localhost:5173") -> Settings:
    return Settings(
        environment=environment,
        app_origin=origin,
        google_client_id=CLIENT_ID,
        google_client_secret=CLIENT_SECRET,
    )


def id_token(claims: Any) -> str:
    payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).rstrip(b"=").decode()
    return f"header.{payload}.signature"


class FakeGoogle:
    def __init__(self) -> None:
        self.requests: list[tuple[str, str, dict[str, str]]] = []
        self.status = 200
        self.body: Any = None
        self.failure: Exception | None = None
        self.claims: dict[str, Any] = {
            "iss": "https://accounts.google.com",
            "aud": CLIENT_ID,
            "sub": "google-sub-1",
            "email": "owner@example.test",
            "email_verified": True,
            "exp": int(time.time()) + 3600,
        }

    def approve(self, login_url: str) -> str:
        """Act as the user approving the login. Returns the state Google sends back."""
        self.query = {
            name: values[0] for name, values in parse_qs(urlsplit(login_url).query).items()
        }
        self.claims.setdefault("nonce", self.query["nonce"])
        return self.query["state"]

    async def send(self, method: str, url: str, *, data: dict[str, str]) -> httpx2.Response:
        self.requests.append((method, url, data))
        if self.failure:
            raise self.failure
        body = {"id_token": id_token(self.claims)} if self.body is None else self.body
        return httpx2.Response(self.status, json=body)
