from datetime import date
from typing import Annotated, Literal, Self

from pydantic import BaseModel, Field, StringConstraints, model_validator

from app.schemas.common import Money, RequestBody, omitted

PromoType = Literal["percent", "fixed"]
PromoStatus = Literal["active", "scheduled", "used_up", "ended", "inactive"]
NewCode = Annotated[
    str,
    StringConstraints(strip_whitespace=True, to_upper=True, pattern=r"^[A-Za-z0-9]{3,20}$"),
]
MaxUses = Annotated[int, Field(strict=True, ge=1, le=1_000_000)]


def check_dates(starts_on: date | None, ends_on: date | None) -> None:
    if starts_on and ends_on and ends_on < starts_on:
        raise ValueError("The last day is before the first day.")


class PromoCreate(RequestBody):
    """`value` is a whole percentage, or cents for a fixed amount."""

    code: NewCode | None = None
    type: PromoType
    value: Annotated[int, Field(strict=True, ge=1, le=1_000_000)]
    max_uses: MaxUses | None = None
    starts_on: date | None = None
    ends_on: date | None = None
    min_spend_cents: Money = 0

    @model_validator(mode="after")
    def check(self) -> Self:
        if self.type == "percent" and self.value > 100:
            raise ValueError("A percentage cannot be over 100.")
        check_dates(self.starts_on, self.ends_on)
        return self


class PromoUpdate(RequestBody):
    max_uses: MaxUses | None = Field(default_factory=omitted)
    starts_on: date | None = Field(default_factory=omitted)
    ends_on: date | None = Field(default_factory=omitted)
    min_spend_cents: Money = Field(default_factory=omitted)

    @model_validator(mode="after")
    def check(self) -> Self:
        check_dates(self.starts_on, self.ends_on)
        return self


class PromoOut(BaseModel):
    id: str
    code: str
    type: PromoType
    value: int
    max_uses: int | None
    used_count: int
    starts_on: date | None
    ends_on: date | None
    min_spend_cents: int
    status: PromoStatus
