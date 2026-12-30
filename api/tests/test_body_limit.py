import asyncio
import json
from collections.abc import AsyncIterator

import pytest

from app.body_limit import MAX_BODY_BYTES, BodyTooLarge, check_declared_size, limit_body
from app.error_handlers import body_too_large


@pytest.mark.parametrize("size", [None, "", "0", str(MAX_BODY_BYTES), "-1", "many"])
def test_declared_sizes_that_are_accepted_or_left_to_be_counted(size: str | None) -> None:
    check_declared_size(size)


@pytest.mark.parametrize("size", [str(MAX_BODY_BYTES + 1), "100000000"])
def test_a_large_declared_size_is_refused(size: str) -> None:
    with pytest.raises(BodyTooLarge):
        check_declared_size(size)


def read(chunk_size: int, chunks: int) -> tuple[int, int, bool]:
    """Return the bytes passed on, the chunks taken from the source, and if it was refused."""
    taken = 0
    passed_on = 0

    async def source() -> AsyncIterator[bytes]:
        nonlocal taken
        for _ in range(chunks):
            taken += 1
            yield bytes(chunk_size)

    async def run() -> bool:
        nonlocal passed_on
        try:
            async for chunk in limit_body(source()):
                passed_on += len(chunk)
        except BodyTooLarge:
            return True
        return False

    refused = asyncio.run(run())
    return passed_on, taken, refused


def test_a_body_at_the_limit_is_passed_on() -> None:
    assert read(MAX_BODY_BYTES // 10, 10) == (MAX_BODY_BYTES, 10, False)


def test_the_rest_of_a_large_body_is_not_read() -> None:
    assert read(MAX_BODY_BYTES // 10, 1000) == (MAX_BODY_BYTES, 11, True)


def test_the_error_uses_the_standard_shape() -> None:
    response = body_too_large()

    assert response.status_code == 413
    assert json.loads(response.body)["error"]["code"] == "REQUEST_TOO_LARGE"
