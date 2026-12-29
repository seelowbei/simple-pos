from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Literal

from app.domain.errors import DomainError
from app.domain.gst import included_gst
from app.domain.money import div_round, format_cents

MAX_LINES = 50
MAX_QTY = 999
MAX_TOTAL_CENTS = 50_000

SINGAPORE = timezone(timedelta(hours=8))


@dataclass(frozen=True, slots=True)
class CartLine:
    item_id: str
    qty: int


@dataclass(frozen=True, slots=True)
class Promo:
    type: Literal["percent", "fixed"]
    value: int
    active: bool = True
    max_uses: int | None = None
    used_count: int = 0
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    min_spend_cents: int = 0


@dataclass(frozen=True, slots=True)
class PricedLine:
    line_no: int
    item_id: str
    unit_price_cents: int
    qty: int
    net_cents: int


@dataclass(frozen=True, slots=True)
class PricedCart:
    lines: tuple[PricedLine, ...]
    subtotal_cents: int
    discount_cents: int
    promo_cents: int
    total_cents: int
    gst_cents: int


def normalize_promo_code(code: str) -> str:
    return code.upper()


def merge_lines(lines: Iterable[CartLine]) -> tuple[CartLine, ...]:
    quantities: dict[str, int] = {}
    for line in lines:
        if line.qty < 1:
            raise DomainError("VALIDATION", "Each quantity must be at least 1.")
        quantities[line.item_id] = quantities.get(line.item_id, 0) + line.qty
    if not 1 <= len(quantities) <= MAX_LINES:
        raise DomainError("VALIDATION", f"A cart needs 1 to {MAX_LINES} different items.")
    if max(quantities.values()) > MAX_QTY:
        raise DomainError("VALIDATION", f"Each quantity must be at most {MAX_QTY}.")
    return tuple(CartLine(item_id, qty) for item_id, qty in quantities.items())


def promo_discount(promo: Promo, subtotal_cents: int, remaining_cents: int, now: datetime) -> int:
    today = _singapore_day(now)
    if not promo.active:
        raise DomainError("PROMO_INVALID", "This code is not active.")
    if promo.starts_at is not None and today < _singapore_day(promo.starts_at):
        raise DomainError("PROMO_INVALID", "This code has not started yet.")
    if promo.ends_at is not None and today > _singapore_day(promo.ends_at):
        raise DomainError("PROMO_INVALID", "This code has ended.")
    if promo.max_uses is not None and promo.used_count >= promo.max_uses:
        raise DomainError("PROMO_USED_UP", "This code has reached its limit.")
    if subtotal_cents < promo.min_spend_cents:
        minimum = format_cents(promo.min_spend_cents)
        raise DomainError("PROMO_INVALID", f"This code needs a subtotal of at least {minimum}.")
    if promo.type == "percent":
        return div_round(remaining_cents * promo.value, 100)
    return min(promo.value, remaining_cents)


def split_total(total_cents: int, gross_cents: Sequence[int]) -> list[int]:
    subtotal = sum(gross_cents)
    shares = [total_cents * gross // subtotal for gross in gross_cents]
    leftover = total_cents - sum(shares)
    by_remainder = sorted(
        range(len(gross_cents)),
        key=lambda index: (-(total_cents * gross_cents[index] % subtotal), index),
    )
    for index in by_remainder[:leftover]:
        shares[index] += 1
    return shares


def price_cart(
    lines: Iterable[CartLine],
    unit_prices: Mapping[str, int],
    *,
    discount_percent: int,
    max_discount_percent: int,
    promo: Promo | None,
    gst_rate_bp: int | None,
    now: datetime,
) -> PricedCart:
    """Price a cart. `unit_prices` holds the price in cents of each item that is on sale."""
    merged = merge_lines(lines)
    if any(line.item_id not in unit_prices for line in merged):
        raise DomainError("ITEM_UNAVAILABLE", "An item in the cart is no longer on sale.")
    if discount_percent < 0:
        raise DomainError("VALIDATION", "The discount cannot be negative.")
    if discount_percent > max_discount_percent:
        raise DomainError(
            "DISCOUNT_TOO_HIGH", f"The discount can be at most {max_discount_percent}%."
        )

    gross = [unit_prices[line.item_id] * line.qty for line in merged]
    subtotal = sum(gross)
    discount = div_round(subtotal * discount_percent, 100)
    remaining = subtotal - discount
    promo_cents = promo_discount(promo, subtotal, remaining, now) if promo else 0
    total = remaining - promo_cents
    if total > MAX_TOTAL_CENTS:
        raise DomainError(
            "ORDER_TOO_LARGE", f"The total can be at most {format_cents(MAX_TOTAL_CENTS)}."
        )

    return PricedCart(
        lines=tuple(
            PricedLine(line_no, line.item_id, unit_prices[line.item_id], line.qty, net)
            for line_no, (line, net) in enumerate(
                zip(merged, split_total(total, gross), strict=True), start=1
            )
        ),
        subtotal_cents=subtotal,
        discount_cents=discount,
        promo_cents=promo_cents,
        total_cents=total,
        gst_cents=included_gst(total, gst_rate_bp),
    )


def _singapore_day(moment: datetime) -> date:
    return moment.astimezone(SINGAPORE).date()
