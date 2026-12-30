import asyncio
from collections.abc import Callable
from datetime import date
from itertools import count
from typing import Any

import pytest
from fastapi.testclient import TestClient
from rows import item, order, order_line, promo, refund, refund_line

from app.db.database import Database, Param, Statement
from app.domain.report import every_day

type OpenShop = Callable[..., TestClient]

DAY = "2026-12-29"
NOON = "2026-12-29T04:00:00Z"

numbers = count(1)


def save(db: Database, *statements: Statement) -> None:
    asyncio.run(db.batch(statements))


def sale(
    order_id: str = "order", *, lines: dict[str, tuple[int, int]] | None = None, **values: Param
) -> list[Statement]:
    """A paid cash order. `lines` maps an item ID to its quantity and `net_cents`."""
    lines = lines or {"item": (2, 1000)}
    subtotal = sum(net for _, net in lines.values())
    row = {
        "id": order_id,
        "order_no": next(numbers),
        "idempotency_key": order_id,
        "status": "paid",
        "payment_method": "cash",
        "subtotal_cents": subtotal,
        "total_cents": subtotal,
        "created_at": NOON,
        "paid_at": NOON,
    }
    return [
        order(**row | values),
        *(
            order_line(
                id=f"{order_id}-{item_id}",
                order_id=order_id,
                line_no=line_no,
                item_id=item_id,
                qty=qty,
                net_cents=net,
            )
            for line_no, (item_id, (qty, net)) in enumerate(lines.items(), 1)
        ),
    ]


def refunded(
    refund_id: str = "refund",
    *,
    order_id: str = "order",
    lines: dict[str, tuple[int, int]],
    **values: Param,
) -> list[Statement]:
    """A refund. `lines` maps an item ID to the quantity and amount refunded."""
    row = {
        "id": refund_id,
        "order_id": order_id,
        "refund_no": next(numbers),
        "idempotency_key": refund_id,
        "amount_cents": sum(amount for _, amount in lines.values()),
        "created_at": NOON,
    }
    return [
        refund(**row | values),
        *(
            refund_line(
                id=f"{refund_id}-{item_id}",
                refund_id=refund_id,
                order_line_id=f"{order_id}-{item_id}",
                qty=qty,
                amount_cents=amount,
            )
            for item_id, (qty, amount) in lines.items()
        ),
    ]


def report(client: TestClient, first: str = DAY, last: str | None = None) -> dict[str, Any]:
    response = client.get("/api/reports/sales", params={"from": first, "to": last or first})
    assert response.status_code == 200, response.text
    figures = response.json()
    check_figures_agree(figures)
    return figures


def check_figures_agree(figures: dict[str, Any]) -> None:
    """The rules that hold for every report, whatever is in it."""
    paid = figures["gross_sales_cents"] - figures["discounts_cents"]
    net = figures["net_sales_cents"]
    assert net == paid - figures["refunds_cents"]
    assert sum(day["net_sales_cents"] for day in figures["by_day"]) == net
    assert sum(sold["net_sales_cents"] for sold in figures["by_item"]) == net
    assert sum(method["total_cents"] for method in figures["by_payment_method"]) == paid
    promo_discounts = sum(code["discount_cents"] for code in figures["by_promo_code"])
    assert promo_discounts <= figures["discounts_cents"]
    assert figures["cash"]["refunds_cents"] == figures["refunds_cents"]
    for part in (figures["gst"], figures["cash"]):
        assert part["net_cents"] == part["sales_cents"] - part["refunds_cents"]


def totals(figures: dict[str, Any]) -> tuple[int, int, int, int]:
    """Gross sales, discounts, refunds and net sales."""
    names = ("gross_sales_cents", "discounts_cents", "refunds_cents", "net_sales_cents")
    gross, discounts, refunds, net = (figures[name] for name in names)
    return gross, discounts, refunds, net


def by_day(figures: dict[str, Any]) -> dict[str, int]:
    return {day["day"]: day["net_sales_cents"] for day in figures["by_day"]}


def by_item(figures: dict[str, Any]) -> list[tuple[str, int, int]]:
    return [(i["item_id"], i["qty"], i["net_sales_cents"]) for i in figures["by_item"]]


def by_method(figures: dict[str, Any]) -> list[tuple[str, int]]:
    return [(m["method"], m["total_cents"]) for m in figures["by_payment_method"]]


def parts(section: dict[str, int]) -> tuple[int, int, int]:
    return section["sales_cents"], section["refunds_cents"], section["net_cents"]


def test_a_period_with_no_sales_has_every_day_at_zero(signed_in: TestClient) -> None:
    figures = report(signed_in, "2026-12-28", "2026-12-30")

    assert totals(figures) == (0, 0, 0, 0)
    assert by_day(figures) == {"2026-12-28": 0, "2026-12-29": 0, "2026-12-30": 0}
    assert figures["by_item"] == figures["by_payment_method"] == figures["by_promo_code"] == []
    assert parts(figures["gst"]) == parts(figures["cash"]) == (0, 0, 0)


# The $40.00 example in docs/spec/business-rules.md.
EXAMPLE = {
    "lines": {"a": (2, 2400), "b": (1, 1600)},
    "subtotal_cents": 5000,
    "discount_percent": 10,
    "discount_cents": 500,
    "promo_code_id": "promo",
    "promo_code": "SAVE5",
    "promo_cents": 500,
    "total_cents": 4000,
    "gst_registered": 1,
    "gst_rate_bp": 900,
    "gst_cents": 330,
}


def add_example(db: Database) -> None:
    save(
        db,
        item(id="a", name="Set lunch"),
        item(id="b", name="Cake"),
        promo(),
        *sale(**EXAMPLE),
    )


def test_a_discounted_sale_with_gst(signed_in: TestClient, db: Database) -> None:
    add_example(db)

    assert report(signed_in) == {
        "gross_sales_cents": 5000,
        "discounts_cents": 1000,
        "refunds_cents": 0,
        "net_sales_cents": 4000,
        "by_day": [{"day": DAY, "net_sales_cents": 4000}],
        "by_item": [
            {"item_id": "a", "name": "Set lunch", "qty": 2, "net_sales_cents": 2400},
            {"item_id": "b", "name": "Cake", "qty": 1, "net_sales_cents": 1600},
        ],
        "by_payment_method": [{"method": "cash", "total_cents": 4000}],
        "by_promo_code": [{"code": "SAVE5", "order_count": 1, "discount_cents": 500}],
        "gst": {"sales_cents": 330, "refunds_cents": 0, "net_cents": 330},
        "cash": {"sales_cents": 4000, "refunds_cents": 0, "net_cents": 4000},
    }


def test_a_partial_refund(signed_in: TestClient, db: Database) -> None:
    add_example(db)
    save(db, *refunded(lines={"a": (1, 1200)}, gst_cents=99))

    figures = report(signed_in)

    assert totals(figures) == (5000, 1000, 1200, 2800)
    assert by_item(figures) == [("b", 1, 1600), ("a", 1, 1200)]
    assert by_method(figures) == [("cash", 4000)]
    assert parts(figures["gst"]) == (330, 99, 231)
    assert parts(figures["cash"]) == (4000, 1200, 2800)
    assert figures["by_promo_code"][0]["discount_cents"] == 500


def test_a_full_refund_in_parts_leaves_nothing(signed_in: TestClient, db: Database) -> None:
    add_example(db)
    save(
        db,
        *refunded("one", lines={"a": (1, 1200)}, gst_cents=99),
        *refunded("two", lines={"b": (1, 1600)}, gst_cents=132),
        *refunded("three", lines={"a": (1, 1200)}, gst_cents=99),
    )

    figures = report(signed_in)

    assert totals(figures) == (5000, 1000, 4000, 0)
    assert by_item(figures) == []
    assert parts(figures["gst"]) == (330, 330, 0)
    assert parts(figures["cash"]) == (4000, 4000, 0)


def test_a_refund_counts_on_its_own_day(signed_in: TestClient, db: Database) -> None:
    add_example(db)
    save(db, *refunded(lines={"b": (1, 1600)}, gst_cents=132, created_at="2026-12-31T04:00:00Z"))

    sold = report(signed_in)
    returned = report(signed_in, "2026-12-31")
    both = report(signed_in, DAY, "2026-12-31")

    assert totals(sold) == (5000, 1000, 0, 4000)
    assert totals(returned) == (0, 0, 1600, -1600)
    assert by_item(returned) == [("b", -1, -1600)]
    assert by_method(returned) == []
    assert parts(returned["gst"]) == (0, 132, -132)
    assert parts(returned["cash"]) == (0, 1600, -1600)
    assert by_day(both) == {DAY: 4000, "2026-12-30": 0, "2026-12-31": -1600}


def test_days_change_at_midnight_in_singapore(signed_in: TestClient, db: Database) -> None:
    save(
        db,
        item(),
        *sale("before", lines={"item": (1, 1)}, paid_at="2026-12-28T15:59:59Z"),
        *sale("first", lines={"item": (1, 20)}, paid_at="2026-12-28T16:00:00Z"),
        *sale("last", lines={"item": (1, 300)}, paid_at="2026-12-29T15:59:59Z"),
        *sale("after", lines={"item": (1, 4000)}, paid_at="2026-12-29T16:00:00Z"),
    )

    assert by_day(report(signed_in)) == {DAY: 320}
    assert by_day(report(signed_in, "2026-12-28", "2026-12-30")) == {
        "2026-12-28": 1,
        "2026-12-29": 320,
        "2026-12-30": 4000,
    }


def test_refund_days_change_at_midnight_in_singapore(signed_in: TestClient, db: Database) -> None:
    save(
        db,
        item(),
        *sale(lines={"item": (4, 4000)}, paid_at="2026-12-01T04:00:00Z"),
        *refunded("before", lines={"item": (1, 1)}, created_at="2026-12-28T15:59:59Z"),
        *refunded("first", lines={"item": (1, 20)}, created_at="2026-12-28T16:00:00Z"),
        *refunded("last", lines={"item": (1, 300)}, created_at="2026-12-29T15:59:59Z"),
        *refunded("after", lines={"item": (1, 3000)}, created_at="2026-12-29T16:00:00Z"),
    )

    assert by_day(report(signed_in)) == {DAY: -320}
    assert by_day(report(signed_in, "2026-12-28", "2026-12-30")) == {
        "2026-12-28": -1,
        "2026-12-29": -320,
        "2026-12-30": -3000,
    }


def test_a_sale_counts_when_paid_not_when_created(signed_in: TestClient, db: Database) -> None:
    save(db, item(), *sale(created_at="2026-12-28T15:50:00Z", paid_at="2026-12-28T16:10:00Z"))

    assert totals(report(signed_in, "2026-12-28")) == (0, 0, 0, 0)
    assert totals(report(signed_in)) == (1000, 0, 0, 1000)


def test_each_payment_method(signed_in: TestClient, db: Database) -> None:
    save(
        db,
        item(),
        *sale("cash", lines={"item": (1, 100)}),
        *sale("stripe", lines={"item": (1, 2000)}, payment_method="paynow_stripe"),
        *sale("stripe-2", lines={"item": (1, 500)}, payment_method="paynow_stripe"),
        *sale("manual", lines={"item": (1, 700)}, payment_method="paynow_manual"),
        *sale(
            "free",
            lines={"item": (3, 0)},
            payment_method="none",
            subtotal_cents=900,
            discount_percent=100,
            discount_cents=900,
        ),
        *refunded(order_id="stripe", lines={"item": (1, 2000)}),
    )

    figures = report(signed_in)

    assert by_method(figures) == [
        ("paynow_stripe", 2500),
        ("paynow_manual", 700),
        ("cash", 100),
        ("none", 0),
    ]
    assert totals(figures) == (4200, 900, 2000, 1300)
    # Refunds are always cash, whatever the order was paid with.
    assert parts(figures["cash"]) == (100, 2000, -1900)


def test_a_free_order_shows_its_items_and_promo(signed_in: TestClient, db: Database) -> None:
    save(
        db,
        item(),
        promo(),
        *sale(
            lines={"item": (2, 0)},
            payment_method="none",
            subtotal_cents=300,
            promo_code_id="promo",
            promo_code="SAVE5",
            promo_cents=300,
        ),
    )

    figures = report(signed_in)

    assert totals(figures) == (300, 300, 0, 0)
    assert by_item(figures) == [("item", 2, 0)]
    assert by_method(figures) == [("none", 0)]
    assert figures["by_promo_code"] == [{"code": "SAVE5", "order_count": 1, "discount_cents": 300}]


def test_promo_codes_leave_out_the_cart_discount(signed_in: TestClient, db: Database) -> None:
    def discounted(order_id: str, code: str, promo_cents: int, discount_cents: int) -> Any:
        total = 1000 - promo_cents - discount_cents
        return sale(
            order_id,
            lines={"item": (1, total)},
            subtotal_cents=1000,
            discount_cents=discount_cents,
            promo_code_id=code,
            promo_code=code,
            promo_cents=promo_cents,
        )

    save(
        db,
        item(),
        promo(id="SMALL", code="SMALL"),
        promo(id="BIG", code="BIG"),
        *discounted("one", "SMALL", 50, 400),
        *discounted("two", "SMALL", 60, 0),
        *discounted("three", "BIG", 200, 0),
        *sale("four", lines={"item": (1, 700)}, subtotal_cents=1000, discount_cents=300),
    )

    figures = report(signed_in)

    assert figures["by_promo_code"] == [
        {"code": "BIG", "order_count": 1, "discount_cents": 200},
        {"code": "SMALL", "order_count": 2, "discount_cents": 110},
    ]
    assert figures["discounts_cents"] == 1010


def test_gst_is_the_amount_saved_on_each_order(signed_in: TestClient, db: Database) -> None:
    gst = {"gst_registered": 1, "gst_rate_bp": 900}
    save(
        db,
        item(),
        *sale("off", lines={"item": (1, 5000)}),
        *sale("one", lines={"item": (1, 105)}, gst_cents=9, **gst),
        *sale("two", lines={"item": (1, 105)}, gst_cents=9, **gst),
    )

    # Working GST out again from the $2.10 total would give 17.
    assert parts(report(signed_in)["gst"]) == (18, 0, 18)


def test_unpaid_and_cancelled_orders_are_left_out(signed_in: TestClient, db: Database) -> None:
    save(
        db,
        item(),
        *sale("pending", status="pending", payment_method=None, paid_at=None),
        *sale("cancelled", status="cancelled", payment_method=None, paid_at=None),
    )

    figures = report(signed_in)

    assert totals(figures) == (0, 0, 0, 0)
    assert figures["by_item"] == figures["by_payment_method"] == []


def test_an_item_is_one_row_with_its_name_today(signed_in: TestClient, db: Database) -> None:
    save(
        db,
        item(id="kopi", name="Kopi (new)"),
        item(id="kaya", name="Kaya toast"),
        *sale("one", lines={"kopi": (1, 300), "kaya": (1, 900)}),
        *sale("two", lines={"kopi": (4, 1200)}),
    )

    figures = report(signed_in)

    assert by_item(figures) == [("kopi", 5, 1500), ("kaya", 1, 900)]
    assert figures["by_item"][0]["name"] == "Kopi (new)"


def test_another_shops_sales_and_refunds_are_left_out(open_shop: OpenShop, db: Database) -> None:
    mine = open_shop()
    theirs = open_shop(id="other")
    save(
        db,
        item(),
        item(id="their-item", owner_id="other"),
        promo(owner_id="other"),
        *sale("mine", lines={"item": (1, 100)}),
        *sale(
            "theirs",
            owner_id="other",
            lines={"their-item": (2, 2000)},
            subtotal_cents=2500,
            promo_code_id="promo",
            promo_code="SAVE5",
            promo_cents=500,
        ),
        *refunded(order_id="theirs", owner_id="other", lines={"their-item": (1, 1000)}),
    )

    figures = report(mine)
    assert totals(figures) == (100, 0, 0, 100)
    assert by_item(figures) == [("item", 1, 100)]
    assert figures["by_promo_code"] == []
    assert totals(report(theirs)) == (2500, 500, 1000, 1000)


def test_the_longest_range_has_every_day(signed_in: TestClient, db: Database) -> None:
    save(db, item(), *sale(paid_at="2028-02-28T16:00:00Z"))

    days = by_day(report(signed_in, "2028-01-01", "2028-12-31"))

    assert len(days) == 366
    assert list(days) == sorted(days)
    assert days["2028-02-29"] == 1000


@pytest.mark.parametrize("day", ["0001-01-01", "9999-12-31"])
def test_the_first_and_last_possible_days(signed_in: TestClient, day: str) -> None:
    assert by_day(report(signed_in, day)) == {day: 0}


@pytest.mark.parametrize(
    "params",
    [
        {},
        {"from": DAY},
        {"to": DAY},
        {"from": "today", "to": DAY},
        {"from": "2026-02-30", "to": "2026-03-01"},
        {"from": "2026-12-30", "to": "2026-12-29"},
        {"from": "2026-01-01", "to": "2027-01-02"},
        {"from": DAY, "to": DAY, "owner_id": "other"},
    ],
)
def test_bad_ranges_are_refused(signed_in: TestClient, params: dict[str, str]) -> None:
    response = signed_in.get("/api/reports/sales", params=params)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION"


def test_the_report_needs_a_session(client: TestClient) -> None:
    response = client.get("/api/reports/sales", params={"from": DAY, "to": DAY})

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "NOT_SIGNED_IN"


def test_every_day_fills_in_quiet_days() -> None:
    days = every_day({"2027-01-01": -5}, date(2026, 12, 31), date(2027, 1, 2))

    assert days == [(date(2026, 12, 31), 0), (date(2027, 1, 1), -5), (date(2027, 1, 2), 0)]
