import asyncio
from collections.abc import Callable, Sequence
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from rows import invoice, item, order, order_line, promo

from app.db.database import Database, Param, Result, Row, Statement
from app.dependencies import get_db

type OpenShop = Callable[..., TestClient]

A, B = ("a", 1), ("b", 1)
EVERYTHING = (("a", 2), B)


def save(db: Database, *statements: Statement) -> None:
    asyncio.run(db.batch(statements))


def rows(db: Database, sql: str, *params: Param) -> list[tuple]:
    found = asyncio.run(db.fetch_all(Statement(sql, params)))
    return [tuple(row.values()) for row in found]


def failure(response: Any) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


def to_json(lines: Sequence[tuple[str, int]]) -> list[dict[str, Any]]:
    return [{"line_id": line_id, "qty": qty} for line_id, qty in lines]


def quote(client: TestClient, *lines: tuple[str, int], order_id: str = "order") -> Any:
    return client.post(f"/api/orders/{order_id}/refunds/quote", json={"lines": to_json(lines)})


def refund(
    client: TestClient,
    *lines: tuple[str, int],
    expected: int,
    key: str = "key",
    reason: str = "Wrong item",
    order_id: str = "order",
) -> Any:
    return client.post(
        f"/api/orders/{order_id}/refunds",
        json={"lines": to_json(lines), "reason": reason, "expected_cents": expected},
        headers={"Idempotency-Key": key},
    )


def refunded(db: Database) -> tuple[int, int, int, int, int]:
    """Refunds, refund lines, units refunded, and the order's refunded amount and GST."""
    [totals] = rows(
        db,
        """
        SELECT (SELECT count(*) FROM refunds), (SELECT count(*) FROM refund_lines),
          (SELECT sum(refunded_qty) FROM order_lines WHERE order_id = 'order'),
          refunded_cents, refunded_gst_cents
        FROM orders WHERE id = 'order'
        """,
    )
    return totals


NOTHING = (0, 0, 0, 0, 0)

# The $40.00 example in docs/spec/business-rules.md.
SALE = {
    "status": "paid",
    "payment_method": "cash",
    "subtotal_cents": 5000,
    "discount_percent": 20,
    "discount_cents": 1000,
    "total_cents": 4000,
    "gst_registered": 1,
    "gst_rate_bp": 900,
    "gst_cents": 330,
}


def add_sale(db: Database, **values: Param) -> None:
    save(
        db,
        item(),
        order(**SALE | values),
        order_line(id="a", name="Set lunch", unit_price_cents=1500, qty=2, net_cents=2400),
        order_line(id="b", line_no=2, name="Cake", unit_price_cents=2000, qty=1, net_cents=1600),
    )


@pytest.fixture
def shop(signed_in: TestClient, db: Database) -> TestClient:
    add_sale(db)
    return signed_in


def test_a_quote_shows_the_refund_and_saves_nothing(shop: TestClient, db: Database) -> None:
    response = quote(shop, B, A)

    assert response.status_code == 200, response.text
    assert response.json() == {
        "lines": [
            {"line_id": "a", "name": "Set lunch", "qty": 1, "amount_cents": 1200},
            {"line_id": "b", "name": "Cake", "qty": 1, "amount_cents": 1600},
        ],
        "amount_cents": 2800,
        "gst_cents": 231,
    }
    assert refunded(db) == NOTHING


def test_a_full_refund_keeps_the_original_totals(shop: TestClient, db: Database) -> None:
    before = shop.get("/api/orders/order").json()
    quoted = quote(shop, *EVERYTHING).json()

    response = refund(shop, *EVERYTHING, expected=4000, reason="  Order made twice ")

    saved = response.json()
    assert response.status_code == 201, response.text
    assert saved == quoted | {
        "id": saved["id"],
        "refund_no": 1,
        "reason": "Order made twice",
        "created_at": saved["created_at"],
    }
    after = shop.get("/api/orders/order").json()
    assert after == before | {
        "lines": [line | {"refunded_qty": line["qty"]} for line in before["lines"]],
        "refunded_cents": 4000,
        "refunded_gst_cents": 330,
        "refunds": [saved],
    }
    assert shop.get("/api/orders").json()["orders"][0]["refunded_cents"] == 4000
    assert refunded(db) == (1, 2, 3, 4000, 330)


def test_partial_refunds_follow_the_worked_example(shop: TestClient, db: Database) -> None:
    saved = []
    for key, line, amount, gst in [("1", A, 1200, 99), ("2", B, 1600, 132), ("3", A, 1200, 99)]:
        quoted = quote(shop, line).json()
        assert (quoted["amount_cents"], quoted["gst_cents"]) == (amount, gst)
        saved.append(refund(shop, line, expected=amount, key=key).json())

    assert [made["refund_no"] for made in saved] == [1, 2, 3]
    assert [(made["amount_cents"], made["gst_cents"]) for made in saved] == [
        (1200, 99),
        (1600, 132),
        (1200, 99),
    ]
    assert shop.get("/api/orders/order").json()["refunds"] == saved
    assert refunded(db) == (3, 3, 3, 4000, 330)


def test_refunding_a_promo_order_adds_up_and_does_not_return_the_use(
    open_shop: OpenShop, db: Database
) -> None:
    client = open_shop(shop_address="1 Test Street", gst_registered=1, gst_reg_no="M0-0000000-0")
    save(
        db,
        item(id="lunch", price_cents=1500),
        item(id="cake", price_cents=2000),
        promo(max_uses=1),
    )
    cart = {
        "lines": [{"item_id": "lunch", "qty": 2}, {"item_id": "cake", "qty": 1}],
        "discount_percent": 10,
        "promo_code": "SAVE5",
    }
    sale = client.post("/api/orders", json=cart, headers={"Idempotency-Key": "sale"}).json()
    client.post(f"/api/orders/{sale['id']}/pay/cash", json={"received_cents": 4000})
    lunch, cake = (line["id"] for line in sale["lines"])

    made = [
        refund(client, (line, 1), expected=amount, key=key, order_id=sale["id"]).json()
        for key, line, amount in [("1", lunch, 1200), ("2", cake, 1600), ("3", lunch, 1200)]
    ]

    assert [(saved["amount_cents"], saved["gst_cents"]) for saved in made] == [
        (1200, 99),
        (1600, 132),
        (1200, 99),
    ]
    after = client.get(f"/api/orders/{sale['id']}").json()
    assert (after["refunded_cents"], after["refunded_gst_cents"]) == (4000, 330)
    assert after["totals"] == sale["totals"]
    assert (after["totals"]["promo_code"], after["totals"]["promo_cents"]) == ("SAVE5", 500)
    assert rows(db, "SELECT used_count FROM promo_codes") == [(1,)]


def test_recorded_refunds_appear_on_the_public_invoice(shop: TestClient, db: Database) -> None:
    save(db, invoice())
    headers = {"X-Invoice-Token": "one"}
    before = shop.get("/api/public/invoice", headers=headers).json()

    made = [
        refund(shop, A, expected=1200, key="1").json(),
        refund(shop, B, expected=1600, key="2").json(),
    ]

    shared = ("created_at", "amount_cents", "gst_cents")
    assert shop.get("/api/public/invoice", headers=headers).json() == before | {
        "refunds": [{name: saved[name] for name in shared} for saved in made]
    }


def test_uneven_single_units_add_up_to_the_amount_paid(signed_in: TestClient, db: Database) -> None:
    total = {"subtotal_cents": 100, "discount_percent": 0, "discount_cents": 0, "total_cents": 100}
    save(
        db,
        item(),
        order(**SALE | total | {"gst_cents": 8}),
        order_line(id="a", unit_price_cents=34, qty=3, net_cents=100),
    )

    made = [
        refund(signed_in, A, expected=expected, key=str(n)).json()
        for n, expected in enumerate([33, 34, 33])
    ]

    assert [saved["gst_cents"] for saved in made] == [3, 3, 2]
    assert refunded(db) == (3, 3, 3, 100, 8)
    assert rows(db, "SELECT DISTINCT typeof(amount_cents), typeof(gst_cents) FROM refunds") == [
        ("integer", "integer")
    ]


def test_an_unregistered_shop_refunds_no_gst(signed_in: TestClient, db: Database) -> None:
    add_sale(db, gst_registered=0, gst_rate_bp=None, gst_cents=0)

    assert refund(signed_in, *EVERYTHING, expected=4000).json()["gst_cents"] == 0


def test_a_refund_can_have_50_lines(signed_in: TestClient, db: Database) -> None:
    total = {"subtotal_cents": 5000, "discount_cents": 0, "total_cents": 5000, "gst_cents": 413}
    save(
        db,
        item(),
        order(**SALE | total),
        *[
            order_line(id=f"l{n}", line_no=n, unit_price_cents=100, qty=1, net_cents=100)
            for n in range(50)
        ],
    )

    response = refund(signed_in, *[(f"l{n}", 1) for n in range(50)], expected=5000)

    assert response.status_code == 201, response.text
    assert refunded(db) == (1, 50, 50, 5000, 413)


@pytest.mark.parametrize("expected", [1199, 1201, 0])
def test_an_amount_that_does_not_match_is_not_refunded(
    shop: TestClient, db: Database, expected: int
) -> None:
    assert failure(refund(shop, A, expected=expected)) == (409, "REFUND_CHANGED")
    assert refunded(db) == NOTHING


def test_no_more_than_was_sold_can_be_refunded(shop: TestClient, db: Database) -> None:
    refund(shop, A, expected=1200)

    assert failure(quote(shop, ("a", 2))) == (422, "NOTHING_TO_REFUND")
    assert failure(refund(shop, ("a", 2), expected=2400, key="2")) == (422, "NOTHING_TO_REFUND")
    assert refunded(db) == (1, 1, 1, 1200, 99)

    refund(shop, A, B, expected=2800, key="3")

    assert failure(refund(shop, A, expected=1200, key="4")) == (422, "NOTHING_TO_REFUND")
    assert refunded(db) == (2, 3, 3, 4000, 330)


@pytest.mark.parametrize(
    "values",
    [
        {"status": "pending", "payment_method": None},
        {"status": "cancelled", "payment_method": None},
    ],
    ids=["unpaid", "cancelled"],
)
def test_an_order_that_is_not_paid_cannot_be_refunded(
    signed_in: TestClient, db: Database, values: dict[str, Param]
) -> None:
    add_sale(db, **values)

    assert failure(quote(signed_in, A)) == (422, "NOTHING_TO_REFUND")
    assert failure(refund(signed_in, A, expected=1200)) == (422, "NOTHING_TO_REFUND")
    assert refunded(db) == NOTHING


def test_a_free_order_cannot_be_refunded(signed_in: TestClient, db: Database) -> None:
    free = {"discount_cents": 500, "total_cents": 0, "subtotal_cents": 500, "gst_cents": 0}
    save(
        db,
        item(),
        order(**SALE | free | {"payment_method": "none"}),
        order_line(id="a", qty=1, net_cents=0),
    )

    assert failure(quote(signed_in, A)) == (422, "NOTHING_TO_REFUND")
    assert failure(refund(signed_in, A, expected=0)) == (422, "NOTHING_TO_REFUND")
    assert refunded(db) == NOTHING


def test_a_line_from_another_order_is_refused(shop: TestClient, db: Database) -> None:
    save(
        db,
        order(**SALE | {"id": "two", "order_no": 2, "idempotency_key": "two"}),
        order_line(id="c", order_id="two"),
    )

    assert failure(quote(shop, ("c", 1))) == (422, "VALIDATION")
    assert failure(refund(shop, A, ("c", 1), expected=1700)) == (422, "VALIDATION")
    assert refunded(db) == NOTHING


@pytest.mark.parametrize("reason", ["", "   ", "x" * 201])
def test_a_refund_needs_a_reason(shop: TestClient, db: Database, reason: str) -> None:
    assert failure(refund(shop, A, expected=1200, reason=reason)) == (422, "VALIDATION")
    assert refunded(db) == NOTHING


def test_another_shops_order_is_not_found(
    shop: TestClient, open_shop: OpenShop, db: Database
) -> None:
    second = open_shop(id="second")

    assert failure(quote(second, A)) == (404, "NOT_FOUND")
    assert failure(refund(second, A, expected=1200)) == (404, "NOT_FOUND")
    assert failure(quote(shop, A, order_id="missing")) == (404, "NOT_FOUND")
    assert refunded(db) == NOTHING


def test_two_shops_can_use_the_same_key(
    shop: TestClient, open_shop: OpenShop, db: Database
) -> None:
    second = open_shop(id="second")
    save(
        db,
        order(**SALE | {"id": "two", "owner_id": "second"}),
        order_line(id="c", order_id="two", net_cents=4000),
    )

    assert refund(shop, A, expected=1200).status_code == 201
    assert refund(second, ("c", 2), expected=4000, order_id="two").status_code == 201


def test_a_repeated_refund_returns_the_first(shop: TestClient, db: Database) -> None:
    first = refund(shop, *EVERYTHING, expected=4000)

    again = refund(shop, *reversed(EVERYTHING), expected=4000)

    assert (again.status_code, again.json()) == (201, first.json())
    assert refunded(db) == (1, 2, 3, 4000, 330)


@pytest.mark.parametrize(
    ("lines", "details"),
    [
        ([("a", 2)], {"expected": 1200}),
        ([B], {"expected": 1200}),
        ([A], {"expected": 1200, "reason": "Cold"}),
        ([A], {"expected": 1201}),
        ([("c", 1)], {"expected": 1200, "order_id": "two"}),
    ],
    ids=["quantity", "item", "reason", "amount", "order"],
)
def test_the_same_key_with_other_details_is_a_conflict(
    shop: TestClient, db: Database, lines: list, details: dict
) -> None:
    save(
        db,
        order(**SALE | {"id": "two", "order_no": 2, "idempotency_key": "two"}),
        order_line(id="c", order_id="two", qty=1, net_cents=1200),
    )
    refund(shop, A, expected=1200)

    assert failure(refund(shop, *lines, **details)) == (409, "IDEMPOTENCY_CONFLICT")
    assert refunded(db) == (1, 1, 1, 1200, 99)


class InterruptedDatabase(Database):
    """Runs another request just before the first statement that contains `sql`."""

    def __init__(self, binding: Any, sql: str, other_request: Callable[[], None]) -> None:
        super().__init__(binding)
        self.sql = sql
        self.other_request: Callable[[], None] | None = other_request

    async def fetch_all(self, statement: Statement) -> list[Row]:
        await self._interrupt([statement])
        return await super().fetch_all(statement)

    async def batch(self, statements: Sequence[Statement]) -> list[Result]:
        await self._interrupt(statements)
        return await super().batch(statements)

    async def _interrupt(self, statements: Sequence[Statement]) -> None:
        if self.other_request and any(self.sql in statement.sql for statement in statements):
            other_request, self.other_request = self.other_request, None
            await asyncio.to_thread(other_request)


BEFORE_ORDER_READ = "SELECT o.id, o.order_no"
BEFORE_KEY_READ = "SELECT id, order_id, request_hash FROM refunds"
BEFORE_WRITE = "INSERT INTO refunds"


def at_once(
    app: FastAPI,
    db: Database,
    moment: str,
    first: Callable[[], Any],
    second: Callable[[], Any],
) -> tuple[Any, Any]:
    """Finish the first request at one moment inside the second."""
    done = []

    def use(database: Database) -> None:
        async def get() -> Database:
            return database

        app.dependency_overrides[get_db] = get

    def other_request() -> None:
        use(db)
        done.append(first())

    use(InterruptedDatabase(db._binding, moment, other_request))
    response = second()
    return done[0], response


@pytest.mark.parametrize("moment", [BEFORE_ORDER_READ, BEFORE_KEY_READ, BEFORE_WRITE])
def test_a_double_tap_makes_one_refund(
    app: FastAPI, shop: TestClient, db: Database, moment: str
) -> None:
    def tap() -> Any:
        return refund(shop, *EVERYTHING, expected=4000)

    first, second = at_once(app, db, moment, tap, tap)

    assert (first.status_code, second.status_code) == (201, 201)
    assert first.json() == second.json()
    assert refunded(db) == (1, 2, 3, 4000, 330)


@pytest.mark.parametrize("lines", [[A], [B]], ids=["same item", "another item"])
@pytest.mark.parametrize("moment", [BEFORE_KEY_READ, BEFORE_WRITE])
def test_two_refunds_at_once_record_only_one(
    app: FastAPI, shop: TestClient, db: Database, moment: str, lines: list
) -> None:
    first, second = at_once(
        app,
        db,
        moment,
        lambda: refund(shop, A, expected=1200, key="1"),
        lambda: refund(shop, *lines, expected=1200 if lines == [A] else 1600, key="2"),
    )

    assert first.status_code == 201
    assert failure(second) == (409, "REFUND_CHANGED")
    assert refunded(db) == (1, 1, 1, 1200, 99)


def test_different_refunds_at_once_with_one_key_are_a_conflict(
    app: FastAPI, shop: TestClient, db: Database
) -> None:
    _, second = at_once(
        app,
        db,
        BEFORE_WRITE,
        lambda: refund(shop, A, expected=1200),
        lambda: refund(shop, B, expected=1600),
    )

    assert failure(second) == (409, "IDEMPOTENCY_CONFLICT")
    assert refunded(db) == (1, 1, 1, 1200, 99)
