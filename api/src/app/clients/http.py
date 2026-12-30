from typing import Any

import httpx2

TIMEOUT_SECONDS = 10


async def send(method: str, url: str, **options: Any) -> httpx2.Response:
    async with httpx2.AsyncClient(timeout=TIMEOUT_SECONDS) as client:
        return await client.request(method, url, **options)
