from typing import Annotated, Self

from pydantic import BaseModel, Field, model_validator

from app.domain.pricing import MAX_LINES
from app.schemas.common import Money, Quantity, RecordId, RequestBody, Timestamp, text


class RefundLineIn(RequestBody):
    line_id: RecordId
    qty: Quantity


class RefundQuoteIn(RequestBody):
    lines: Annotated[list[RefundLineIn], Field(min_length=1, max_length=MAX_LINES)]

    @model_validator(mode="after")
    def check_lines_are_different(self) -> Self:
        if len({line.line_id for line in self.lines}) < len(self.lines):
            raise ValueError("Each line can appear only once.")
        return self


class RefundCreate(RefundQuoteIn):
    """`expected_cents` is the amount shown to the cashier."""

    reason: Annotated[str, text(200)]
    expected_cents: Money


class RefundLineOut(BaseModel):
    line_id: str
    name: str
    qty: int
    amount_cents: int


class RefundQuoteOut(BaseModel):
    lines: list[RefundLineOut]
    amount_cents: int
    gst_cents: int


class RefundOut(RefundQuoteOut):
    id: str
    refund_no: int
    reason: str
    created_at: Timestamp
