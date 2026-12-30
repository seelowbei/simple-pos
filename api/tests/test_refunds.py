import random
from dataclasses import replace
from datetime import UTC, datetime

import pytest

from app.domain.errors import DomainError
from app.domain.pricing import CartLine, PricedCart, Promo, quote_cart
from app.domain.refunds import PaidLine, Refund, RefundRequestLine, calculate_refund, line_refund

NOW = datetime(2026, 12, 30, 4, 0, tzinfo=UTC)


class PaidOrder:
    def __init__(self, cart: PricedCart, gst_rate_bp: int | None) -> None:
        self.lines = [
            PaidLine(line.item_id, line.qty, line.net_cents, refunded_qty=0) for line in cart.lines
        ]
        self.gst_rate_bp = gst_rate_bp
        self.refunded_cents = 0
        self.refunded_gst_cents = 0

    def refund(self, *requested: tuple[str, int]) -> Refund:
        refund = calculate_refund(
            self.lines,
            [RefundRequestLine(*line) for line in requested],
            refunded_cents=self.refunded_cents,
            refunded_gst_cents=self.refunded_gst_cents,
            gst_rate_bp=self.gst_rate_bp,
        )
        quantities = {line.order_line_id: line.qty for line in refund.lines}
        self.lines = [
            replace(line, refunded_qty=line.refunded_qty + quantities.get(line.order_line_id, 0))
            for line in self.lines
        ]
        self.refunded_cents += refund.amount_cents
        self.refunded_gst_cents += refund.gst_cents
        return refund

    def error_code(self, *requested: tuple[str, int]) -> str:
        with pytest.raises(DomainError) as caught:
            self.refund(*requested)
        return caught.value.code


def example_order(gst_rate_bp: int | None = 900, promo_cents: int = 500) -> PaidOrder:
    cart = quote_cart(
        [CartLine("a", 2), CartLine("b", 1)],
        {"a": 1500, "b": 2000},
        discount_percent=10,
        max_discount_percent=20,
        promo=Promo(type="fixed", value=promo_cents),
        gst_rate_bp=gst_rate_bp,
        now=NOW,
    ).priced
    return PaidOrder(cart, gst_rate_bp)


def test_the_worked_example() -> None:
    order = example_order()

    refunds = [order.refund(("a", 1)), order.refund(("b", 1)), order.refund(("a", 1))]

    assert [(refund.amount_cents, refund.gst_cents) for refund in refunds] == [
        (1200, 99),
        (1600, 132),
        (1200, 99),
    ]
    assert (order.refunded_cents, order.refunded_gst_cents) == (4000, 330)


def test_a_full_refund() -> None:
    refund = example_order().refund(("b", 1), ("a", 2))

    assert (refund.amount_cents, refund.gst_cents) == (4000, 330)
    assert [(line.order_line_id, line.qty, line.amount_cents) for line in refund.lines] == [
        ("a", 2, 2400),
        ("b", 1, 1600),
    ]


def test_an_unregistered_shop_refunds_no_gst() -> None:
    assert example_order(gst_rate_bp=None).refund(("a", 2), ("b", 1)).gst_cents == 0


def test_single_units_of_an_uneven_line_add_up() -> None:
    assert [line_refund(100, 3, refunded, 1) for refunded in range(3)] == [33, 34, 33]


def test_a_unit_worth_less_than_a_cent_can_be_refunded() -> None:
    assert [line_refund(1, 3, refunded, 1) for refunded in range(3)] == [0, 1, 0]


def test_repeated_lines_are_merged() -> None:
    refund = example_order().refund(("a", 1), ("a", 1))

    assert [(line.order_line_id, line.qty) for line in refund.lines] == [("a", 2)]


def test_no_more_than_the_remaining_quantity_can_be_refunded() -> None:
    order = example_order()

    assert order.error_code(("a", 3)) == "NOTHING_TO_REFUND"
    assert order.error_code(("a", 2), ("a", 1)) == "NOTHING_TO_REFUND"
    order.refund(("a", 1))
    assert order.error_code(("a", 2)) == "NOTHING_TO_REFUND"
    order.refund(("a", 1), ("b", 1))
    assert order.error_code(("a", 1)) == "NOTHING_TO_REFUND"


def test_a_free_order_cannot_be_refunded() -> None:
    assert example_order(promo_cents=9999).error_code(("a", 1)) == "NOTHING_TO_REFUND"


@pytest.mark.parametrize("requested", [[], [("a", 0)], [("a", 2), ("a", -1)], [("other", 1)]])
def test_a_bad_request_is_rejected(requested: list[tuple[str, int]]) -> None:
    assert example_order().error_code(*requested) == "VALIDATION"


def test_random_refund_orders_add_up() -> None:
    rng = random.Random(5)
    for _ in range(1000):
        prices = {f"item-{n}": rng.randint(1, 1000) for n in range(rng.randint(1, 8))}
        rate_bp = rng.choice([None, 0, 700, 900, 10_000])
        cart = quote_cart(
            [CartLine(item_id, rng.randint(1, 6)) for item_id in prices],
            prices,
            discount_percent=rng.randint(0, 90),
            max_discount_percent=90,
            promo=rng.choice([None, Promo(type="percent", value=rng.randint(1, 90))]),
            gst_rate_bp=rate_bp,
            now=NOW,
        ).priced
        if cart.total_cents == 0:
            continue
        order = PaidOrder(cart, rate_bp)
        while left := [line for line in order.lines if line.refunded_qty < line.qty]:
            chosen = rng.sample(left, rng.randint(1, len(left)))
            refund = order.refund(
                *(
                    (line.order_line_id, rng.randint(1, line.qty - line.refunded_qty))
                    for line in chosen
                )
            )
            assert refund.gst_cents >= 0
            assert all(line.amount_cents >= 0 for line in refund.lines)
            assert order.refunded_cents <= cart.total_cents
            assert order.refunded_gst_cents <= cart.gst_cents

        assert order.refunded_cents == cart.total_cents
        assert order.refunded_gst_cents == cart.gst_cents
