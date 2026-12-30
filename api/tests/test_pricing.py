import random
from datetime import UTC, datetime
from typing import Any

import pytest

from app.domain.errors import DomainError
from app.domain.gst import included_gst
from app.domain.pricing import (
    CartLine,
    CartQuote,
    PricedCart,
    Promo,
    merge_lines,
    normalize_promo_code,
    quote_cart,
    split_total,
)

NOW = datetime(2026, 12, 30, 4, 0, tzinfo=UTC)


def price(lines: list[tuple[str, int]], prices: dict[str, int], **options: Any) -> PricedCart:
    defaults = {
        "discount_percent": 0,
        "max_discount_percent": 100,
        "promo": None,
        "gst_rate_bp": 900,
        "now": NOW,
    }
    quote = quote_cart([CartLine(*line) for line in lines], prices, **(defaults | options))
    if quote.priced is None:
        raise DomainError(quote.problems[0].code, quote.problems[0].message)
    return quote.priced


def error_code(lines: list[tuple[str, int]], prices: dict[str, int], **options: Any) -> str:
    with pytest.raises(DomainError) as caught:
        price(lines, prices, **options)
    return caught.value.code


def test_the_worked_example() -> None:
    cart = price(
        [("a", 2), ("b", 1)],
        {"a": 1500, "b": 2000},
        discount_percent=10,
        promo=Promo(type="fixed", value=500),
    )

    assert cart.subtotal_cents == 5000
    assert cart.discount_cents == 500
    assert cart.promo_cents == 500
    assert cart.total_cents == 4000
    assert cart.gst_cents == 330
    assert [(line.line_no, line.item_id, line.net_cents) for line in cart.lines] == [
        (1, "a", 2400),
        (2, "b", 1600),
    ]


def test_an_unregistered_shop_has_no_gst() -> None:
    assert price([("a", 1)], {"a": 4000}, gst_rate_bp=None).gst_cents == 0


def test_repeated_items_are_merged_in_first_seen_order() -> None:
    cart = price([("b", 1), ("a", 2), ("b", 3)], {"a": 100, "b": 200})

    assert [(line.line_no, line.item_id, line.qty) for line in cart.lines] == [
        (1, "b", 4),
        (2, "a", 2),
    ]


def test_the_item_limit_counts_different_items() -> None:
    fifty = [(f"item-{n}", 1) for n in range(50)]
    prices = {f"item-{n}": 1 for n in range(51)}

    assert len(price([*fifty, ("item-0", 1)], prices).lines) == 50
    assert error_code([*fifty, ("item-50", 1)], prices) == "VALIDATION"
    assert error_code([], prices) == "VALIDATION"


def test_the_quantity_limit_applies_after_merging() -> None:
    assert merge_lines([CartLine("a", 998), CartLine("a", 1)]) == (CartLine("a", 999),)
    assert error_code([("a", 998), ("a", 2)], {"a": 1}) == "VALIDATION"


@pytest.mark.parametrize("qty", [0, -1])
def test_a_bad_quantity_is_rejected_before_merging(qty: int) -> None:
    assert error_code([("a", 5), ("a", qty)], {"a": 1}) == "VALIDATION"


def test_an_item_without_a_price_is_unavailable() -> None:
    assert error_code([("a", 1), ("gone", 1)], {"a": 100}) == "ITEM_UNAVAILABLE"


def quote(lines: list[tuple[str, int]], prices: dict[str, int], **options: Any) -> CartQuote:
    defaults = {"discount_percent": 0, "max_discount_percent": 20, "promo": None}
    cart = [CartLine(*line) for line in lines]
    return quote_cart(cart, prices, gst_rate_bp=None, now=NOW, **(defaults | options))


def test_a_quote_lists_every_problem_at_once() -> None:
    result = quote(
        [("a", 1), ("gone", 1), ("lost", 1)],
        {"a": 100},
        discount_percent=21,
        promo_code="NOPE",
    )

    assert [(problem.code, problem.item_id) for problem in result.problems] == [
        ("ITEM_UNAVAILABLE", "gone"),
        ("ITEM_UNAVAILABLE", "lost"),
        ("DISCOUNT_TOO_HIGH", None),
        ("PROMO_INVALID", None),
    ]
    assert result.priced is None
    assert [line.item_id for line in result.lines] == ["a"]


def test_the_minimum_spend_waits_until_every_item_is_available() -> None:
    lines, prices = [("a", 1), ("gone", 1)], {"a": 100}
    minimum = Promo(type="fixed", value=100, min_spend_cents=1000)
    inactive = Promo(type="fixed", value=100, active=False)

    def codes(promo: Promo) -> list[str]:
        return [problem.code for problem in quote(lines, prices, promo=promo).problems]

    assert codes(minimum) == ["ITEM_UNAVAILABLE"]
    assert codes(inactive) == ["ITEM_UNAVAILABLE", "PROMO_INVALID"]


def test_the_discount_limit() -> None:
    options = {"max_discount_percent": 20}

    cart = price([("a", 1)], {"a": 1000}, discount_percent=20, **options)

    assert cart.total_cents == 800
    code = error_code([("a", 1)], {"a": 1000}, discount_percent=21, **options)
    assert code == "DISCOUNT_TOO_HIGH"
    assert error_code([("a", 1)], {"a": 1000}, discount_percent=-1, **options) == "VALIDATION"


def test_the_total_limit() -> None:
    assert price([("a", 1)], {"a": 50_000}).total_cents == 50_000
    assert error_code([("a", 1)], {"a": 50_001}) == "ORDER_TOO_LARGE"


def test_the_total_limit_applies_after_discounts() -> None:
    options = {"discount_percent": 10, "promo": Promo(type="fixed", value=5000)}

    assert price([("a", 1)], {"a": 61_111}, **options).total_cents == 50_000
    assert error_code([("a", 1)], {"a": 61_112}, **options) == "ORDER_TOO_LARGE"


def test_a_percentage_promo_applies_after_the_discount_and_rounds_half_up() -> None:
    cart = price([("a", 1)], {"a": 105}, discount_percent=10, promo=Promo(type="percent", value=50))

    assert (cart.discount_cents, cart.promo_cents, cart.total_cents) == (11, 47, 47)


@pytest.mark.parametrize(
    "promo", [Promo(type="fixed", value=9999), Promo(type="percent", value=100)]
)
def test_a_promo_can_make_the_order_free_but_not_negative(promo: Promo) -> None:
    cart = price([("a", 1), ("b", 1)], {"a": 300, "b": 200}, promo=promo)

    assert (cart.promo_cents, cart.total_cents, cart.gst_cents) == (500, 0, 0)
    assert [line.net_cents for line in cart.lines] == [0, 0]


def test_a_cart_of_free_items_costs_nothing() -> None:
    cart = price([("a", 2), ("b", 1)], {"a": 0, "b": 0}, discount_percent=10, gst_rate_bp=900)

    assert (cart.subtotal_cents, cart.total_cents, cart.gst_cents) == (0, 0, 0)
    assert [line.net_cents for line in cart.lines] == [0, 0]


def test_a_free_item_takes_no_share_of_the_total() -> None:
    cart = price([("a", 1), ("b", 3)], {"a": 0, "b": 100}, discount_percent=10)

    assert [line.net_cents for line in cart.lines] == [0, 270]


def test_the_minimum_spend_is_checked_before_the_discount() -> None:
    promo = Promo(type="fixed", value=100, min_spend_cents=1000)

    assert price([("a", 1)], {"a": 1000}, discount_percent=50, promo=promo).total_cents == 400
    assert error_code([("a", 1)], {"a": 999}, promo=promo) == "PROMO_INVALID"


def test_an_inactive_promo_is_invalid() -> None:
    promo = Promo(type="fixed", value=100, active=False)

    assert error_code([("a", 1)], {"a": 1000}, promo=promo) == "PROMO_INVALID"


def test_the_promo_use_limit() -> None:
    last_use = Promo(type="fixed", value=100, max_uses=3, used_count=2)
    used_up = Promo(type="fixed", value=100, max_uses=3, used_count=3)

    assert price([("a", 1)], {"a": 1000}, promo=last_use).promo_cents == 100
    assert error_code([("a", 1)], {"a": 1000}, promo=used_up) == "PROMO_USED_UP"


@pytest.mark.parametrize(
    ("now", "usable"),
    [
        (datetime(2026, 12, 31, 15, 59, 59, tzinfo=UTC), False),
        (datetime(2026, 12, 31, 16, 0, 0, tzinfo=UTC), True),
        (datetime(2027, 1, 31, 15, 59, 59, 999_999, tzinfo=UTC), True),
        (datetime(2027, 1, 31, 16, 0, 0, tzinfo=UTC), False),
    ],
)
@pytest.mark.parametrize(
    "ends_at",
    [datetime(2027, 1, 30, 16, tzinfo=UTC), datetime(2027, 1, 31, 15, 59, 59, tzinfo=UTC)],
    ids=["start-of-last-day", "end-of-last-day"],
)
def test_promo_dates_are_whole_singapore_days(
    now: datetime, usable: bool, ends_at: datetime
) -> None:
    promo = Promo(
        type="fixed",
        value=100,
        starts_at=datetime(2026, 12, 31, 16, tzinfo=UTC),
        ends_at=ends_at,
    )

    if usable:
        assert price([("a", 1)], {"a": 1000}, promo=promo, now=now).promo_cents == 100
    else:
        assert error_code([("a", 1)], {"a": 1000}, promo=promo, now=now) == "PROMO_INVALID"


def test_promo_codes_ignore_case() -> None:
    assert normalize_promo_code("Save5") == "SAVE5"


@pytest.mark.parametrize(
    ("total", "gross", "shares"),
    [
        (100, [1, 1, 1], [34, 33, 33]),
        (200, [1, 1, 1], [67, 67, 66]),
        (10, [1, 5, 1], [2, 7, 1]),
        (10, [1, 2, 4], [1, 3, 6]),
        (0, [5, 5], [0, 0]),
    ],
)
def test_leftover_cents_go_to_the_largest_remainders(
    total: int, gross: list[int], shares: list[int]
) -> None:
    assert split_total(total, gross) == shares


def test_random_carts_add_up() -> None:
    rng = random.Random(5)
    priced = 0
    for _ in range(2000):
        prices = {f"item-{n}": rng.randint(1, 2000) for n in range(rng.randint(1, 50))}
        lines = [(item_id, rng.randint(1, 5)) for item_id in prices]
        rate_bp = rng.choice([None, 0, 700, 900, 10_000])
        promo = rng.choice(
            [
                None,
                Promo(type="percent", value=rng.randint(1, 100)),
                Promo(type="fixed", value=rng.randint(1, 5000)),
            ]
        )
        try:
            cart = price(
                lines,
                prices,
                discount_percent=rng.randint(0, 100),
                promo=promo,
                gst_rate_bp=rate_bp,
            )
        except DomainError as error:
            assert error.code == "ORDER_TOO_LARGE"
            continue
        priced += 1

        assert cart.total_cents == cart.subtotal_cents - cart.discount_cents - cart.promo_cents
        assert 0 <= cart.total_cents <= 50_000
        assert sum(line.net_cents for line in cart.lines) == cart.total_cents
        assert cart.gst_cents == included_gst(cart.total_cents, rate_bp)
        for line in cart.lines:
            exact = cart.total_cents * line.unit_price_cents * line.qty
            assert abs(line.net_cents * cart.subtotal_cents - exact) < cart.subtotal_cents

    assert priced > 1000
