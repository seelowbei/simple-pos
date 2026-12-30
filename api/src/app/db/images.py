from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any


class ImageStorageError(Exception):
    """Workers KV refused or failed a request."""


@contextmanager
def storage_errors() -> Iterator[None]:
    try:
        yield
    except Exception as error:
        raise ImageStorageError(str(error)) from error


def key(owner_id: str, image_id: str) -> str:
    return f"{owner_id}/{image_id}"


class ImageFiles:
    """Item images in Workers KV. Every key starts with the owner ID."""

    def __init__(self, binding: Any) -> None:
        self._binding = binding

    async def save(self, *, owner_id: str, image_id: str, image: bytes) -> None:
        with storage_errors():
            await self._binding.put(key(owner_id, image_id), image)

    async def read(self, *, owner_id: str, image_id: str) -> bytes | None:
        with storage_errors():
            image = await self._binding.get(key(owner_id, image_id), "arrayBuffer")
            return None if image is None else bytes(image)

    async def delete(self, *, owner_id: str, image_id: str) -> None:
        with storage_errors():
            await self._binding.delete(key(owner_id, image_id))
