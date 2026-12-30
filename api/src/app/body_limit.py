from collections.abc import AsyncIterable, AsyncIterator, Sized

MAX_BODY_BYTES = 1_000_000


class BodyTooLarge(Exception):
    pass


def check_declared_size(content_length: str | None) -> None:
    if content_length and content_length.isdecimal() and int(content_length) > MAX_BODY_BYTES:
        raise BodyTooLarge


async def limit_body[Chunk: Sized](chunks: AsyncIterable[Chunk]) -> AsyncIterator[Chunk]:
    """Pass the body on, but stop at the limit when its size was not declared."""
    size = 0
    async for chunk in chunks:
        size += len(chunk)
        if size > MAX_BODY_BYTES:
            raise BodyTooLarge
        yield chunk
