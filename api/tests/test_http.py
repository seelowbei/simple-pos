import asyncio

import httpx2
import pytest

from app.clients import http


def test_a_connection_problem_hides_the_request(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fail(*args: object, **options: object) -> None:
        raise httpx2.ConnectTimeout("secret detail")

    monkeypatch.setattr(httpx2.AsyncClient, "request", fail)

    with pytest.raises(http.ConnectionFailed) as error:
        asyncio.run(http.send("POST", "https://example.test", data={"code": "secret"}))

    assert str(error.value) == "ConnectTimeout"
