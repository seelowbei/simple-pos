from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Literal

from app.domain.errors import DomainError, ErrorCode
from app.domain.gst import included_gst
from app.domain.money import div_round, format_cents

MAX_LINES = 50
MAX_QTY = 999
MAX_TOTAL_CENTS = 50_000

SINGAPORE = timezone(timedelta(hours=8))

type PromoType = Literal["percent", "fixed"]
type PromoStatus = Literal["active", "scheduled", "used_up", "ended", "inactive"]

PROMO_PROBLEMS: dict[PromoStatus, tuple[ErrorCode, str]] = {
    "inactive": (ErrorCode.PROMO_INVALID, "This code is not active."),
    "scheduled": (ErrorCode.PROMO_INVALID, "This code has not started yet."),
    "ended": (ErrorCode.PROMO_INVALID, "This code has ended."),
    "used_up": (ErrorCode.PROMO_USED_UP, "This code has reached its limit."),
}


@dataclass(frozen=True, slots=True)
class CartLine:
    item_id: str
    qty: int


@dataclass(frozen=True, slots=True)
class Cart:
    """What the cashier asked for. The server adds the prices."""

    lines: tuple[CartLine, ...]
    discount_percent: int = 0
    promo_code: str | None = None


@dataclass(frozen=True, slots=True)
class Promo:
    type: PromoType
    value: int
    active: bool = True
    max_uses: int | None = None
    used_count: int = 0
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    min_spend_cents: int = 0

    @property
    def starts_on(self) -> date | None:
        return None if self.starts_at is None else _singapore_day(self.starts_at)

    @property
    def ends_on(self) -> date | None:
        return None if self.ends_at is None else _singapore_day(self.ends_at)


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


@dataclass(frozen=True, slots=True)
class QuotedLine:
    item_id: str
    unit_price_cents: int
    qty: int

    @property
    def amount_cents(self) -> int:
        return self.unit_price_cents * self.qty


@dataclass(frozen=True, slots=True)
class CartProblem:
    """`item_id` is set only when the problem is one item."""

    code: ErrorCode
    message: str
    item_id: str | None = None


@dataclass(frozen=True, slots=True)
class CartQuote:
    """`priced` is None while there are problems. Unavailable items are left out of `lines`."""

    lines: tuple[QuotedLine, ...]
    priced: PricedCart | None
    problems: tuple[CartProblem, ...]


def normalize_promo_code(code: str) -> str:
    return code.upper()


def merge_lines(lines: Iterable[CartLine]) -> tuple[CartLine, ...]:
    quantities: dict[str, int] = {}
    for line in lines:
        if line.qty < 1:
            raise DomainError(ErrorCode.VALIDATION, "Each quantity must be at least 1.")
        quantities[line.item_id] = quantities.get(line.item_id, 0) + line.qty
    if not 1 <= len(quantities) <= MAX_LINES:
        raise DomainError(ErrorCode.VALIDATION, f"A cart needs 1 to {MAX_LINES} different items.")
    if max(quantities.values()) > MAX_QTY:
        raise DomainError(ErrorCode.VALIDATION, f"Each quantity must be at most {MAX_QTY}.")
    return tuple(CartLine(item_id, qty) for item_id, qty in quantities.items())


def promo_status(promo: Promo, now: datetime) -> PromoStatus:
    today = _singapore_day(now)
    if not promo.active:
        return "inactive"
    if promo.starts_on is not None and today < promo.starts_on:
        return "scheduled"
    if promo.ends_on is not None and today > promo.ends_on:
        return "ended"
    if promo.max_uses is not None and promo.used_count >= promo.max_uses:
        return "used_up"
    return "active"


def check_promo_is_usable(promo: Promo, now: datetime) -> None:
    if problem := PROMO_PROBLEMS.get(promo_status(promo, now)):
        raise DomainError(*problem)


def promo_discount(promo: Promo, subtotal_cents: int, remaining_cents: int, now: datetime) -> int:
    check_promo_is_usable(promo, now)
    if subtotal_cents < promo.min_spend_cents:
        minimum = format_cents(promo.min_spend_cents)
        raise DomainError(
            ErrorCode.PROMO_INVALID, f"This code needs a subtotal of at least {minimum}."
        )
    if promo.type == "percent":
        return div_round(remaining_cents * promo.value, 100)
    return min(promo.value, remaining_cents)


def split_total(total_cents: int, gross_cents: Sequence[int]) -> list[int]:
    subtotal = sum(gross_cents)
    if subtotal == 0:
        return [0] * len(gross_cents)
    shares = [total_cents * gross // subtotal for gross in gross_cents]
    leftover = total_cents - sum(shares)
    by_remainder = sorted(
        range(len(gross_cents)),
        key=lambda index: (-(total_cents * gross_cents[index] % subtotal), index),
    )
    for index in by_remainder[:leftover]:
        shares[index] += 1
    return shares


def quote_cart(
    lines: Iterable[CartLine],
    unit_prices: Mapping[str, int],
    *,
    discount_percent: int,
    max_discount_percent: int,
    promo: Promo | None,
    gst_rate_bp: int | None,
    now: datetime,
    promo_code: str | None = None,
) -> CartQuote:
    """Price a cart, or list everything that stops it from being sold.

    `unit_prices` holds the price in cents of each item that is on sale. A `promo_code` without
    its `promo` is a code that was not found.
    """
    if discount_percent < 0:
        raise DomainError(ErrorCode.VALIDATION, "The discount cannot be negative.")
    merged = merge_lines(lines)
    quoted = tuple(
        QuotedLine(line.item_id, unit_prices[line.item_id], line.qty)
        for line in merged
        if line.item_id in unit_prices
    )
    problems = [
        CartProblem(ErrorCode.ITEM_UNAVAILABLE, "This item is no longer on sale.", line.item_id)
        for line in merged
        if line.item_id not in unit_prices
    ]
    has_every_item = not problems
    if discount_percent > max_discount_percent:
        message = f"The discount can be at most {max_discount_percent}%."
        problems.append(CartProblem(ErrorCode.DISCOUNT_TOO_HIGH, message))

    subtotal = sum(line.amount_cents for line in quoted)
    discount = div_round(subtotal * discount_percent, 100)
    remaining = subtotal - discount
    promo_cents = 0
    try:
        if promo is None and promo_code is not None:
            raise DomainError(ErrorCode.PROMO_INVALID, "This code is not valid.")
        if promo is not None and has_every_item:
            promo_cents = promo_discount(promo, subtotal, remaining, now)
        elif promo is not None:
            check_promo_is_usable(promo, now)
    except DomainError as error:
        problems.append(CartProblem(error.code, error.message))

    total = remaining - promo_cents
    if not problems and total > MAX_TOTAL_CENTS:
        message = f"The total can be at most {format_cents(MAX_TOTAL_CENTS)}."
        problems.append(CartProblem(ErrorCode.ORDER_TOO_LARGE, message))
    if problems:
        return CartQuote(lines=quoted, priced=None, problems=tuple(problems))

    shares = split_total(total, [line.amount_cents for line in quoted])
    priced = PricedCart(
        lines=tuple(
            PricedLine(line_no, line.item_id, line.unit_price_cents, line.qty, net)
            for line_no, (line, net) in enumerate(zip(quoted, shares, strict=True), start=1)
        ),
        subtotal_cents=subtotal,
        discount_cents=discount,
        promo_cents=promo_cents,
        total_cents=total,
        gst_cents=included_gst(total, gst_rate_bp),
    )
    return CartQuote(lines=quoted, priced=priced, problems=())


def _singapore_day(moment: datetime) -> date:
    return moment.astimezone(SINGAPORE).date()
