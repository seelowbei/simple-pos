from typing import Annotated, Any, Literal

from fastapi import Header
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints

from app.domain.errors import ErrorCode

Money = Annotated[int, Field(strict=True, ge=0, le=1_000_000)]
Percent = Annotated[int, Field(strict=True, ge=0, le=100)]
BasisPoints = Annotated[int, Field(strict=True, ge=0, le=10_000)]
Quantity = Annotated[int, Field(strict=True, ge=1, le=999)]
RecordId = Annotated[str, StringConstraints(min_length=1, max_length=64)]
IdempotencyKey = Annotated[str, Header(alias="Idempotency-Key", min_length=1, max_length=100)]

EmailAddress = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$"),
]

PaymentMethod = Literal["cash", "paynow_stripe", "paynow_manual", "none"]

Timestamp = AwareDatetime


def text(max_length: int) -> Any:
    return StringConstraints(strip_whitespace=True, min_length=1, max_length=max_length)


def omitted() -> Any:
    """Default for a PATCH field that may be left out but not set to null.

    Read the body with model_dump(exclude_unset=True), so this value is never used.
    """
    return None


class RequestBody(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ErrorDetail(BaseModel):
    code: ErrorCode
    message: str


class ErrorOut(BaseModel):
    error: ErrorDetail


class Totals(BaseModel):
    """Discounts are positive amounts. `gst_rate_bp` is null if the shop is not registered."""

    subtotal_cents: int
    discount_percent: int
    discount_cents: int
    promo_code: str | None
    promo_cents: int
    total_cents: int
    gst_rate_bp: int | None
    gst_cents: int
