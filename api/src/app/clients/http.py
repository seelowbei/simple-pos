from typing import Any

import httpx2

TIMEOUT_SECONDS = 10


class ConnectionFailed(Exception):
    """The service could not be reached, or did not answer in time."""


async def send(method: str, url: str, **options: Any) -> httpx2.Response:
    try:
        async with httpx2.AsyncClient(timeout=TIMEOUT_SECONDS) as client:
            return await client.request(method, url, **options)
    except httpx2.HTTPError as error:
        raise ConnectionFailed(type(error).__name__) from None
