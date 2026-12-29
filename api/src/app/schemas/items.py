from typing import Annotated

from pydantic import BaseModel, Field

from app.schemas.common import RequestBody, omitted, text

ItemName = Annotated[str, text(100)]
Sku = Annotated[str, text(50)]
Price = Annotated[int, Field(strict=True, ge=1, le=100_000)]


class ItemCreate(RequestBody):
    name: ItemName
    sku: Sku | None = None
    price_cents: Price


class ItemUpdate(RequestBody):
    name: ItemName = Field(default_factory=omitted)
    sku: Sku | None = Field(default_factory=omitted)
    price_cents: Price = Field(default_factory=omitted)
    active: bool = Field(default_factory=omitted)


class ItemOut(BaseModel):
    id: str
    name: str
    sku: str | None
    price_cents: int
    image_url: str | None
    active: bool
