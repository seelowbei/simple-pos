"""Stands in for Mailjet's Send API. Tests replace `http.send` with `FakeMailjet.send`."""

import asyncio
from typing import Any

import httpx2

API_KEY = "fake-mailjet-key"
SECRET_KEY = "fake-mailjet-secret"


class FakeMailjet:
    def __init__(self) -> None:
        self.requests: list[tuple[str, str, tuple[str, str]]] = []
        self.messages: list[dict[str, Any]] = []
        self.status = 200
        self.body: Any = {"Messages": [{"Status": "success"}]}
        self.failure: Exception | None = None

    async def send(
        self, method: str, url: str, *, auth: tuple[str, str], json: dict[str, Any]
    ) -> httpx2.Response:
        self.requests.append((method, url, auth))
        self.messages += json["Messages"]
        # Let other requests run, as a real one would.
        await asyncio.sleep(0)
        if self.failure:
            raise self.failure
        if isinstance(self.body, str):
            return httpx2.Response(self.status, text=self.body)
        return httpx2.Response(self.status, json=self.body)
