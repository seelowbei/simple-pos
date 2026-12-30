import asyncio
from collections.abc import Callable, Sequence
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from rows import attempt, invoice, item, order, order_line, refund, refund_line, usage

from app.db import payment_attempts
from app.db.database import Database, Param, Result, Statement
from app.dependencies import get_db
from app.domain.times import singapore_day
from app.services import daily_limits

type OpenShop = Callable[..., TestClient]

CART = {"lines": [{"item_id": "a", "qty": 2}, {"item_id": "b", "qty": 1}]}
GST_SHOP = {
    "shop_name": "Kopi Corner",
    "shop_address": "1 Test Street",
    "gst_registered": 1,
    "gst_reg_no": "M0-0000000-0",
}


def save(db: Database, *statements: Statement) -> None:
    asyncio.run(db.batch(statements))


def rows(db: Database, sql: str, *params: Param) -> list[tuple]:
    found = asyncio.run(db.fetch_all(Statement(sql, params)))
    return [tuple(row.values()) for row in found]


def failure(response: Any) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


def create(client: TestClient, body: dict = CART, key: str = "key") -> Any:
    return client.post("/api/orders", json=body, headers={"Idempotency-Key": key})


def quote(client: TestClient, body: dict = CART) -> dict[str, Any]:
    response = client.post("/api/cart/quote", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def cancel(client: TestClient, order_id: str = "order") -> Any:
    return client.post(f"/api/orders/{order_id}/cancel")


def listed(client: TestClient, **params: str) -> list[str]:
    response = client.get("/api/orders", params=params)
    assert response.status_code == 200, response.text
    return [order["order_no"] for order in response.json()["orders"]]


def add_items(db: Database) -> None:
    save(
        db,
        item(id="a", name="Set lunch", price_cents=1500),
        item(id="b", name="Cake", price_cents=2000),
    )


@pytest.fixture
def shop(signed_in: TestClient, db: Database) -> TestClient:
    add_items(db)
    return signed_in


@pytest.fixture
def gst_shop(open_shop: OpenShop, db: Database) -> TestClient:
    client = open_shop(**GST_SHOP)
    add_items(db)
    return client


def test_a_quote_and_its_order_have_the_same_lines_and_totals(gst_shop: TestClient) -> None:
    body = CART | {"discount_percent": 20}

    quoted, created = quote(gst_shop, body), create(gst_shop, body).json()

    assert quoted["problems"] == []
    assert quoted["totals"] == created["totals"]
    assert quoted["totals"] == {
        "subtotal_cents": 5000,
        "discount_percent": 20,
        "discount_cents": 1000,
        "promo_code": None,
        "promo_cents": 0,
        "total_cents": 4000,
        "gst_rate_bp": 900,
        "gst_cents": 330,
    }
    assert quoted["lines"][0] == {
        "item_id": "a",
        "name": "Set lunch",
        "unit_price_cents": 1500,
        "qty": 2,
        "amount_cents": 3000,
    }
    shared = quoted["lines"][0].keys()
    assert [{key: line[key] for key in shared} for line in created["lines"]] == quoted["lines"]
    assert [line["net_cents"] for line in created["lines"]] == [2400, 1600]


def test_a_new_order_is_unpaid(shop: TestClient) -> None:
    response = create(shop)

    created = response.json()
    assert response.status_code == 201
    assert created | {"lines": [], "totals": {}} == {
        "id": created["id"],
        "order_no": "ORD-000001",
        "status": "pending",
        "payment_method": None,
        "lines": [],
        "totals": {},
        "refunded_cents": 0,
        "refunded_gst_cents": 0,
        "cash_received_cents": None,
        "change_cents": None,
        "created_at": created["created_at"],
        "paid_at": None,
        "sold_by": "owner@example.test",
        "invoice": None,
        "refunds": [],
        "stripe_payment": None,
        "payment_warnings": [],
    }
    assert shop.get(f"/api/orders/{created['id']}").json() == created


def test_an_unregistered_shop_shows_no_gst(shop: TestClient, db: Database) -> None:
    save(db, Statement("UPDATE owners SET gst_reg_no = 'M0'"))

    for totals in (quote(shop)["totals"], create(shop).json()["totals"]):
        assert (totals["gst_rate_bp"], totals["gst_cents"]) == (None, 0)
    assert rows(db, "SELECT gst_registered, gst_reg_no, gst_rate_bp FROM orders") == [
        (0, None, None)
    ]


def test_an_order_keeps_the_details_from_when_it_was_made(
    gst_shop: TestClient, db: Database
) -> None:
    created = create(gst_shop).json()

    save(
        db,
        Statement("UPDATE items SET name = 'New name', price_cents = 1, active = 0"),
        Statement("UPDATE owners SET shop_name = 'New', shop_address = 'New', gst_rate_bp = 1000"),
    )

    assert gst_shop.get(f"/api/orders/{created['id']}").json() == created
    assert rows(db, "SELECT shop_name, shop_address, gst_reg_no, gst_rate_bp FROM orders") == [
        ("Kopi Corner", "1 Test Street", "M0-0000000-0", 900)
    ]


def test_repeated_items_become_one_line(shop: TestClient) -> None:
    body = {"lines": [{"item_id": "a", "qty": 1}, {"item_id": "b", "qty": 1}] * 2}

    assert [(line["item_id"], line["qty"]) for line in create(shop, body).json()["lines"]] == [
        ("a", 2),
        ("b", 2),
    ]


def test_an_order_can_have_50_lines(signed_in: TestClient, db: Database) -> None:
    names = [f'Item "{n}" 咖啡' for n in range(50)]
    save(db, *[item(id=f"i{n}", name=name, price_cents=n + 1) for n, name in enumerate(names)])
    body = {"lines": [{"item_id": f"i{n}", "qty": n % 3 + 1} for n in range(50)]}

    created = create(signed_in, body).json()

    assert [line["name"] for line in created["lines"]] == names
    assert sum(line["net_cents"] for line in created["lines"]) == created["totals"]["total_cents"]
    assert rows(db, "SELECT DISTINCT typeof(qty), typeof(net_cents) FROM order_lines") == [
        ("integer", "integer")
    ]


PROBLEMS = [
    ({"lines": [{"item_id": "a", "qty": 1}, {"item_id": "gone", "qty": 1}]}, "ITEM_UNAVAILABLE"),
    ({"lines": [{"item_id": "hidden", "qty": 1}]}, "ITEM_UNAVAILABLE"),
    ({"lines": [{"item_id": "other", "qty": 1}]}, "ITEM_UNAVAILABLE"),
    (CART | {"discount_percent": 21}, "DISCOUNT_TOO_HIGH"),
    (CART | {"promo_code": "nope"}, "PROMO_INVALID"),
    ({"lines": [{"item_id": "cent", "qty": 1}, {"item_id": "big", "qty": 1}]}, "ORDER_TOO_LARGE"),
]


@pytest.mark.parametrize(("body", "code"), PROBLEMS)
def test_a_cart_with_a_problem_is_quoted_without_totals_and_not_ordered(
    shop: TestClient, open_shop: OpenShop, db: Database, body: dict, code: str
) -> None:
    open_shop(id="second")
    save(
        db,
        item(id="hidden", active=0),
        item(id="other", owner_id="second"),
        item(id="cent", price_cents=1),
        item(id="big", price_cents=50_000),
    )

    quoted, response = quote(shop, body), create(shop, body)

    [problem] = quoted["problems"]
    assert (quoted["totals"], problem["code"]) == (None, code)
    assert (problem["item_id"] is not None) == (code == "ITEM_UNAVAILABLE")
    assert failure(response) == (422, code)
    assert response.json()["error"]["message"] == problem["message"]
    assert rows(db, "SELECT (SELECT count(*) FROM orders), next_order_no FROM owners") == [
        (0, 1),
        (0, 1),
    ]


def test_a_total_of_exactly_500_dollars_is_accepted(shop: TestClient, db: Database) -> None:
    save(db, item(id="big", price_cents=50_000))

    response = create(shop, {"lines": [{"item_id": "big", "qty": 1}]})

    assert response.json()["totals"]["total_cents"] == 50_000


def test_a_quote_shows_every_problem_and_the_lines_on_sale(shop: TestClient) -> None:
    lines = [*CART["lines"], {"item_id": "gone", "qty": 1}]

    quoted = quote(shop, {"lines": lines, "discount_percent": 100, "promo_code": "nope"})

    assert [line["item_id"] for line in quoted["lines"]] == ["a", "b"]
    assert [(problem["code"], problem["item_id"]) for problem in quoted["problems"]] == [
        ("ITEM_UNAVAILABLE", "gone"),
        ("DISCOUNT_TOO_HIGH", None),
        ("PROMO_INVALID", None),
    ]


def test_a_quote_saves_nothing(shop: TestClient, db: Database) -> None:
    quote(shop)

    assert rows(db, "SELECT count(*) FROM orders") == [(0,)]


def test_order_numbers_count_up_for_each_shop(
    shop: TestClient, open_shop: OpenShop, db: Database
) -> None:
    second = open_shop(id="second")
    save(db, item(id="other", owner_id="second"))
    other_cart = {"lines": [{"item_id": "other", "qty": 1}]}

    numbers = [create(shop, key=key).json()["order_no"] for key in ("1", "2")]

    assert numbers == ["ORD-000001", "ORD-000002"]
    assert create(second, other_cart, key="1").json()["order_no"] == "ORD-000001"


def test_the_same_key_and_cart_return_the_same_order(shop: TestClient, db: Database) -> None:
    first = create(shop)
    save(db, Statement("UPDATE items SET active = 0, price_cents = 1"))

    again = create(shop, CART | {"discount_percent": 0, "promo_code": None})

    assert again.status_code == 201
    assert again.json() == first.json()
    assert rows(db, "SELECT count(*), max(order_no) FROM orders") == [(1, 1)]


@pytest.mark.parametrize(
    "body",
    [
        CART | {"discount_percent": 1},
        CART | {"promo_code": "SAVE5"},
        {"lines": [{"item_id": "a", "qty": 3}, {"item_id": "b", "qty": 1}]},
        {"lines": CART["lines"][:1]},
    ],
)
def test_the_same_key_with_another_cart_is_a_conflict(
    shop: TestClient, db: Database, body: dict
) -> None:
    create(shop)

    assert failure(create(shop, body)) == (409, "IDEMPOTENCY_CONFLICT")
    assert rows(db, "SELECT count(*) FROM orders") == [(1,)]


class SlowReader(Database):
    """Misses an order made by a simultaneous request until its own write fails."""

    def __init__(self, binding: Any, before_write: Callable[[], None]) -> None:
        super().__init__(binding)
        self.before_write: Callable[[], None] | None = before_write

    async def batch(self, statements: Sequence[Statement]) -> list[Result]:
        if self.before_write and any("INSERT INTO orders" in s.sql for s in statements):
            before_write, self.before_write = self.before_write, None
            await asyncio.to_thread(before_write)
        return await super().batch(statements)


def create_twice_at_once(
    app: FastAPI, client: TestClient, db: Database, first_body: dict = CART
) -> tuple[Any, Any]:
    first = []

    def make_first() -> None:
        async def plain_db() -> Database:
            return db

        app.dependency_overrides[get_db] = plain_db
        first.append(create(client, first_body))

    slow = SlowReader(db._binding, make_first)

    async def slow_db() -> Database:
        return slow

    app.dependency_overrides[get_db] = slow_db
    second = create(client)
    return first[0], second


def test_two_requests_at_once_with_one_key_make_one_order(
    app: FastAPI, shop: TestClient, db: Database
) -> None:
    first, second = create_twice_at_once(app, shop, db)

    assert (first.status_code, second.status_code) == (201, 201)
    assert first.json() == second.json()
    assert rows(db, "SELECT count(*) FROM orders") == [(1,)]
    assert rows(db, "SELECT count(*) FROM order_lines") == [(2,)]
    assert rows(db, "SELECT next_order_no FROM owners") == [(2,)]


def test_two_different_carts_at_once_with_one_key_are_a_conflict(
    app: FastAPI, shop: TestClient, db: Database
) -> None:
    _, second = create_twice_at_once(app, shop, db, CART | {"discount_percent": 5})

    assert failure(second) == (409, "IDEMPOTENCY_CONFLICT")
    assert rows(db, "SELECT count(*) FROM orders") == [(1,)]


@pytest.fixture
def demo(open_shop: OpenShop, db: Database) -> TestClient:
    client = open_shop(**GST_SHOP, is_demo=1, google_sub=None)
    add_items(db)
    return client


def used_today(db: Database, count: int) -> Statement:
    day = singapore_day(daily_limits.datetime.now(daily_limits.UTC))
    return usage(key="demo-orders", day=day, count=count, max_count=500)


def test_the_demo_shop_takes_500_new_orders_a_day(demo: TestClient, db: Database) -> None:
    save(db, used_today(db, 499))

    last = create(demo, key="last")

    assert last.status_code == 201
    assert failure(create(demo, key="over")) == (429, "LIMIT_REACHED")
    assert create(demo, key="last").json() == last.json()
    assert rows(db, "SELECT count FROM usage_counters") == [(500,)]
    assert rows(db, "SELECT count(*), max(next_order_no) FROM orders, owners") == [(1, 2)]


def test_two_requests_at_once_use_up_only_one_demo_order(
    app: FastAPI, demo: TestClient, db: Database
) -> None:
    save(db, used_today(db, 499))

    first, second = create_twice_at_once(app, demo, db)

    assert (first.status_code, second.status_code) == (201, 201)
    assert first.json() == second.json()
    assert rows(db, "SELECT count FROM usage_counters") == [(500,)]


def test_other_shops_have_no_order_limit(shop: TestClient, db: Database) -> None:
    create(shop)

    assert rows(db, "SELECT * FROM usage_counters") == []


def test_an_order_shows_its_refunds_and_latest_stripe_attempt(
    signed_in: TestClient, db: Database
) -> None:
    save(
        db,
        item(),
        order(status="paid", payment_method="paynow_stripe", refunded_cents=500),
        order_line(refunded_qty=1),
        invoice(),
        attempt(id="z", status="cancelled"),
        attempt(id="a", status="succeeded"),
        refund(),
        refund_line(),
    )

    saved = signed_in.get("/api/orders/order").json()

    assert saved["refunded_cents"] == 500
    assert saved["lines"][0]["refunded_qty"] == 1
    assert saved["refunds"] == [
        {
            "id": "refund",
            "refund_no": 1,
            "lines": [{"line_id": "line", "name": "Kopi O", "qty": 1, "amount_cents": 500}],
            "amount_cents": 500,
            "gst_cents": 0,
            "reason": "Wrong item",
            "created_at": "2026-01-01T00:00:00Z",
        }
    ]
    assert saved["stripe_payment"] == {
        "status": "succeeded",
        "expires_at": "2026-01-01T01:00:00Z",
    }
    assert saved["invoice"] == {
        "invoice_no": "INV-000001",
        "issued_at": "2026-01-01T00:00:00Z",
        "url": "http://localhost:5173/invoice#one",
    }
    assert saved["payment_warnings"] == []


@pytest.mark.parametrize(
    ("status", "method"), [("cancelled", None), ("paid", "cash"), ("paid", "paynow_manual")]
)
def test_a_stripe_payment_that_came_too_late_is_a_warning(
    signed_in: TestClient, db: Database, status: str, method: str | None
) -> None:
    save(
        db,
        order(status=status, payment_method=method),
        attempt(status="succeeded"),
        order(id="fine", order_no=2, idempotency_key="two", status="cancelled"),
        attempt(id="closed", order_id="fine", status="cancelled"),
    )
    warning = {
        "order_id": "order",
        "order_no": "ORD-000001",
        "order_status": status,
        "amount_cents": 1000,
        "reason": "late_payment",
    }

    assert signed_in.get("/api/orders/order").json()["payment_warnings"] == [warning]
    assert signed_in.get("/api/orders/fine").json()["payment_warnings"] == []
    assert signed_in.get("/api/orders").json()["payment_warnings"] == [warning]
    assert signed_in.get("/api/orders", params={"q": "ORD-000002"}).json()["payment_warnings"] == []


def test_an_unpaid_order_can_be_cancelled_and_a_repeat_is_harmless(
    shop: TestClient, db: Database
) -> None:
    order_id = create(shop).json()["id"]

    first, second = cancel(shop, order_id), cancel(shop, order_id)

    assert (first.status_code, second.status_code) == (200, 200)
    assert first.json()["status"] == "cancelled"
    assert first.json() == second.json()
    assert rows(db, "SELECT count(*) FROM invoices") == [(0,)]


def test_a_paid_order_cannot_be_cancelled(signed_in: TestClient, db: Database) -> None:
    save(db, order(status="paid", payment_method="cash"))

    assert failure(cancel(signed_in)) == (409, "ORDER_NOT_PENDING")
    assert rows(db, "SELECT status FROM orders") == [("paid",)]


@pytest.mark.parametrize("status", ["creating", "open", "failed"])
def test_an_attempt_started_while_cancelling_blocks_it(
    signed_in: TestClient, db: Database, monkeypatch: pytest.MonkeyPatch, status: str
) -> None:
    save(db, order(), attempt(status=status))

    async def none_yet(*args: Any, **values: Any) -> None:
        return None

    monkeypatch.setattr(payment_attempts, "find_live", none_yet)

    assert failure(cancel(signed_in)) == (409, "PAYMENT_LIVE")
    assert rows(db, "SELECT status FROM orders") == [("pending",)]


def test_a_closed_attempt_does_not_block_cancelling(signed_in: TestClient, db: Database) -> None:
    save(db, order(), attempt(status="cancelled"))

    assert cancel(signed_in).json()["status"] == "cancelled"


def numbered(count: int, **values: Param) -> list[Statement]:
    return [
        order(id=f"o{n}", order_no=n, idempotency_key=f"k{n}", **values)
        for n in range(1, count + 1)
    ]


def test_the_list_is_newest_first_and_shows_a_summary(signed_in: TestClient, db: Database) -> None:
    save(
        db,
        order(
            id="paid",
            order_no=2,
            idempotency_key="two",
            status="paid",
            payment_method="cash",
            created_at="2026-01-02T00:00:00Z",
            paid_at="2026-01-02T00:01:00Z",
        ),
        invoice(order_id="paid", invoice_no=7),
        order(),
    )

    assert signed_in.get("/api/orders").json() == {
        "orders": [
            {
                "id": "paid",
                "order_no": "ORD-000002",
                "invoice_no": "INV-000007",
                "status": "paid",
                "payment_method": "cash",
                "total_cents": 1000,
                "refunded_cents": 0,
                "created_at": "2026-01-02T00:00:00Z",
                "paid_at": "2026-01-02T00:01:00Z",
                "sold_by": None,
            },
            {
                "id": "order",
                "order_no": "ORD-000001",
                "invoice_no": None,
                "status": "pending",
                "payment_method": None,
                "total_cents": 1000,
                "refunded_cents": 0,
                "created_at": "2026-01-01T00:00:00Z",
                "paid_at": None,
                "sold_by": None,
            },
        ],
        "next_cursor": None,
        "payment_warnings": [],
    }


@pytest.mark.parametrize(
    ("count", "pages"), [(0, [0]), (50, [50]), (51, [50, 1]), (101, [50, 50, 1])]
)
def test_the_list_has_50_orders_a_page(
    signed_in: TestClient, db: Database, count: int, pages: list[int]
) -> None:
    if count:
        save(db, *numbered(count), attempt(order_id="o1", status="succeeded"))
        save(db, Statement("UPDATE orders SET status = 'cancelled'"))
    found, sizes, params = [], [], {}
    while True:
        page = signed_in.get("/api/orders", params=params).json()
        found += [order["order_no"] for order in page["orders"]]
        sizes.append(len(page["orders"]))
        assert len(page["payment_warnings"]) == bool(count)
        if page["next_cursor"] is None:
            break
        params = {"cursor": page["next_cursor"]}

    assert sizes == pages
    assert found == [f"ORD-{n:06d}" for n in range(count, 0, -1)]


def test_the_list_filters_by_singapore_day(signed_in: TestClient, db: Database) -> None:
    times = [
        "2026-01-01T15:59:59Z",
        "2026-01-01T16:00:00Z",
        "2026-01-02T15:59:59Z",
        "2026-01-02T16:00:00Z",
    ]
    save(
        db,
        *[
            order(id=f"o{n}", order_no=n, idempotency_key=f"k{n}", created_at=time)
            for n, time in enumerate(times, start=1)
        ],
    )

    day = "2026-01-02"
    assert listed(signed_in, **{"from": day, "to": day}) == ["ORD-000003", "ORD-000002"]
    assert listed(signed_in, **{"from": day}) == ["ORD-000004", "ORD-000003", "ORD-000002"]
    assert listed(signed_in, to=day) == ["ORD-000003", "ORD-000002", "ORD-000001"]
    assert listed(signed_in, **{"from": "0001-01-01", "to": "9999-12-31"}) == listed(signed_in)


@pytest.mark.parametrize(
    ("q", "found"),
    [
        ("ORD-000012", ["ORD-000012"]),
        ("ord-000012", ["ORD-000012"]),
        ("12", ["ORD-000012"]),
        ("INV-000345", ["ORD-000003"]),
        ("345", ["ORD-000003"]),
        ("INV-", ["ORD-000003"]),
        ("000000", []),
        ("%", []),
        ("  ", [f"ORD-{n:06d}" for n in range(12, 0, -1)]),
    ],
)
def test_the_list_finds_order_and_invoice_numbers(
    signed_in: TestClient, db: Database, q: str, found: list[str]
) -> None:
    save(db, *numbered(12), invoice(order_id="o3", invoice_no=345))

    assert listed(signed_in, q=q) == found


def test_list_filters_combine_with_pages(signed_in: TestClient, db: Database) -> None:
    save(
        db,
        *numbered(60),
        order(id="late", order_no=61, idempotency_key="late", created_at="2026-02-01T00:00:00Z"),
    )
    params = {"to": "2026-01-31", "q": "ORD-0000"}

    first = signed_in.get("/api/orders", params=params).json()

    assert first["orders"][0]["order_no"] == "ORD-000060"
    assert len(listed(signed_in, **params, cursor=first["next_cursor"])) == 10


@pytest.mark.parametrize(
    "cursor", ["x", "1", "2026-01-01T00:00:00Z_", "2026-01-01T00:00:00Z_1' OR"]
)
def test_a_bad_cursor_is_refused(signed_in: TestClient, cursor: str) -> None:
    response = signed_in.get("/api/orders", params={"cursor": cursor})

    assert failure(response) == (422, "VALIDATION")


def test_another_shop_cannot_see_or_change_an_order(
    signed_in: TestClient, open_shop: OpenShop, db: Database
) -> None:
    second = open_shop(id="second")
    save(db, order(status="cancelled"), attempt(status="succeeded"))
    save(db, order(id="unpaid", order_no=2, idempotency_key="two"))

    for response in (
        second.get("/api/orders/unpaid"),
        cancel(second, "unpaid"),
        second.post("/api/orders/unpaid/pay/cash", json={"received_cents": 1000}),
        second.post("/api/orders/unpaid/pay/none"),
        signed_in.get("/api/orders/missing"),
        cancel(signed_in, "missing"),
    ):
        assert failure(response) == (404, "NOT_FOUND")
    empty = {"orders": [], "next_cursor": None, "payment_warnings": []}
    assert second.get("/api/orders").json() == empty
    assert rows(db, "SELECT status FROM orders ORDER BY id") == [("cancelled",), ("pending",)]


ROUTES = [
    ("POST", "/cart/quote", CART),
    ("POST", "/orders", CART),
    ("GET", "/orders", None),
    ("GET", "/orders/order", None),
    ("POST", "/orders/order/cancel", None),
    ("POST", "/orders/order/pay/cash", {"received_cents": 1000}),
    ("POST", "/orders/order/pay/none", None),
]


@pytest.mark.parametrize(("method", "path", "body"), ROUTES)
def test_order_routes_need_a_session_and_the_apps_origin(
    client: TestClient, signed_in: TestClient, method: str, path: str, body: dict | None
) -> None:
    def send(sender: TestClient, origin: str) -> Any:
        headers = {"Origin": origin, "Idempotency-Key": "key"}
        return sender.request(method, "/api" + path, json=body, headers=headers)

    assert failure(send(client, "http://localhost:5173")) == (401, "NOT_SIGNED_IN")
    if method != "GET":
        assert failure(send(signed_in, "https://evil.test")) == (403, "BAD_ORIGIN")


def test_an_order_of_free_items_is_paid_without_a_payment(
    signed_in: TestClient, db: Database
) -> None:
    save(db, item(id="a", name="Tap water", price_cents=0))
    cart = {"lines": [{"item_id": "a", "qty": 2}]}

    assert quote(signed_in, cart)["totals"]["total_cents"] == 0
    order = create(signed_in, cart).json()
    paid = signed_in.post(f"/api/orders/{order['id']}/pay/none")

    assert (paid.status_code, paid.json()["status"]) == (200, "paid")
