from dataclasses import dataclass

MAX_IMAGE_BYTES = 100_000
MAX_ACTIVE_ITEMS = 100
MAX_ITEMS = 500
JPEG_SIGNATURE = b"\xff\xd8\xff"


@dataclass(frozen=True, slots=True)
class Item:
    id: str
    name: str
    sku: str | None
    price_cents: int
    image_id: str | None
    active: bool


def is_jpeg(image: bytes) -> bool:
    return image.startswith(JPEG_SIGNATURE)


def image_url(image_id: str | None, *, is_demo: bool) -> str | None:
    """The demo shop's images are static files. Every other shop's are served by the API."""
    if image_id is None:
        return None
    return f"/demo-items/{image_id}.svg" if is_demo else f"/api/images/{image_id}"
