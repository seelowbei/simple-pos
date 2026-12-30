import asyncio
from collections.abc import Callable, Sequence
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from rows import attempt, item, order, promo

from app.db.database import Database, Param, Result, Statement
from app.dependencies import get_db

type OpenShop = Callable[..., TestClient]

NEW = {"type": "percent", "value": 10}
CART = {"lines": [{"item_id": "item", "qty": 1}], "promo_code": "SAVE5"}
PAST = {"starts_at": "2025-12-31T16:00:00Z", "ends_at": "2026-01-31T15:59:59Z"}
FUTURE = {"starts_at": "2098-12-31T16:00:00Z", "ends_at": "2099-01-31T15:59:59Z"}


def save(db: Database, *statements: Statement) -> None:
    asyncio.run(db.batch(statements))


def rows(db: Database, sql: str) -> list[tuple]:
    return [tuple(row.values()) for row in asyncio.run(db.fetch_all(Statement(sql)))]


def used(db: Database) -> int:
    [(count,)] = rows(db, "SELECT used_count FROM promo_codes WHERE id = 'promo'")
    return count


def failure(response: Any) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


def create(client: TestClient, key: str = "key", **changes: Any) -> Any:
    return client.post("/api/orders", json=CART | changes, headers={"Idempotency-Key": key})


def cancel(client: TestClient, order_id: str) -> Any:
    return client.post(f"/api/orders/{order_id}/cancel")


@pytest.fixture
def shop(signed_in: TestClient, db: Database) -> TestClient:
    save(db, item(price_cents=2000))
    return signed_in


def test_a_new_code_is_returned_and_listed(signed_in: TestClient, db: Database) -> None:
    body = {
        "code": " save10 ",
        "type": "percent",
        "value": 10,
        "max_uses": 3,
        "starts_on": "2026-01-01",
        "ends_on": "2099-01-31",
        "min_spend_cents": 1000,
    }

    response = signed_in.post("/api/promos", json=body)

    created = response.json()
    assert response.status_code == 201
    assert created == body | {
        "id": created["id"],
        "code": "SAVE10",
        "used_count": 0,
        "status": "active",
    }
    assert signed_in.get("/api/promos").json() == [created]
    assert rows(db, "SELECT starts_at, ends_at, typeof(value) FROM promo_codes") == [
        ("2025-12-31T16:00:00Z", "2099-01-31T15:59:59Z", "integer")
    ]


def test_a_code_is_generated_if_none_is_given(signed_in: TestClient) -> None:
    first, second = (signed_in.post("/api/promos", json=NEW).json() for _ in range(2))

    assert first["code"] != second["code"]
    assert first["code"].isalnum() and first["code"].isupper() and len(first["code"]) == 8
    assert (first["max_uses"], first["starts_on"], first["ends_on"]) == (None, None, None)
    assert first["min_spend_cents"] == 0


def test_a_code_can_be_used_once_in_each_shop(
    signed_in: TestClient, open_shop: OpenShop, db: Database
) -> None:
    second = open_shop(id="second")
    save(db, promo(active=0))
    body = NEW | {"code": "save5"}

    assert failure(signed_in.post("/api/promos", json=body)) == (422, "VALIDATION")
    assert second.post("/api/promos", json=body).status_code == 201


def test_the_first_and_last_possible_days_are_kept(signed_in: TestClient) -> None:
    days = {"starts_on": "0001-01-01", "ends_on": "9999-12-31"}

    created = signed_in.post("/api/promos", json=NEW | days).json()

    assert created == created | days | {"status": "active"}


def test_codes_are_listed_in_order_with_their_status(signed_in: TestClient, db: Database) -> None:
    save(
        db,
        promo(id="1", code="E"),
        promo(id="2", code="D", max_uses=2, used_count=2),
        promo(id="3", code="C", **PAST, max_uses=2, used_count=2),
        promo(id="4", code="B", **FUTURE),
        promo(id="5", code="A", **FUTURE, active=0),
    )

    listed = signed_in.get("/api/promos").json()

    assert [(saved["code"], saved["status"]) for saved in listed] == [
        ("A", "inactive"),
        ("B", "scheduled"),
        ("C", "ended"),
        ("D", "used_up"),
        ("E", "active"),
    ]


def test_an_edit_changes_only_the_fields_sent(signed_in: TestClient, db: Database) -> None:
    save(db, promo(**PAST, max_uses=5, used_count=2, min_spend_cents=100))
    [before] = signed_in.get("/api/promos").json()

    def edit(**changes: Any) -> dict[str, Any]:
        response = signed_in.patch("/api/promos/promo", json=changes)
        assert response.status_code == 200, response.text
        return response.json()

    assert edit() == before
    assert edit(max_uses=2) == before | {"max_uses": 2}
    assert edit(max_uses=None, min_spend_cents=0) == before | {
        "max_uses": None,
        "min_spend_cents": 0,
    }
    ended = edit(ends_on="2026-02-01")
    assert (ended["starts_on"], ended["ends_on"]) == ("2026-01-01", "2026-02-01")
    cleared = edit(ends_on=None)
    assert (cleared["starts_on"], cleared["ends_on"]) == ("2026-01-01", None)
    assert cleared["status"] == "active"
    assert signed_in.get("/api/promos").json() == [cleared]


@pytest.mark.parametrize(
    "changes",
    [
        {"max_uses": 1},
        {"starts_on": "2026-02-01"},
        {"ends_on": "2025-12-31"},
        {"starts_on": "2026-03-02", "ends_on": "2026-03-01"},
        {"min_spend_cents": None},
    ],
)
def test_an_edit_that_does_not_fit_the_saved_code_is_refused(
    signed_in: TestClient, db: Database, changes: dict
) -> None:
    save(db, promo(**PAST, max_uses=5, used_count=2))
    before = signed_in.get("/api/promos").json()

    assert failure(signed_in.patch("/api/promos/promo", json=changes)) == (422, "VALIDATION")
    assert signed_in.get("/api/promos").json() == before


def test_a_code_is_deactivated_and_a_repeat_is_harmless(
    signed_in: TestClient, db: Database
) -> None:
    save(db, promo(used_count=2))

    first, second = (signed_in.delete("/api/promos/promo") for _ in range(2))

    assert (first.status_code, first.json()["status"]) == (200, "inactive")
    assert first.json() == second.json() == signed_in.get("/api/promos").json()[0]
    assert first.json()["used_count"] == 2


def test_another_shop_cannot_see_change_or_use_a_code(
    shop: TestClient, open_shop: OpenShop, db: Database
) -> None:
    second = open_shop(id="second")
    save(db, promo(), item(id="other", owner_id="second", price_cents=2000))
    before = rows(db, "SELECT * FROM promo_codes")
    lines = [{"item_id": "other", "qty": 1}]

    assert second.get("/api/promos").json() == []
    for response in (
        second.patch("/api/promos/promo", json={"max_uses": 1}),
        second.patch("/api/promos/promo", json={}),
        second.delete("/api/promos/promo"),
        shop.patch("/api/promos/missing", json={"max_uses": 1}),
        shop.delete("/api/promos/missing"),
    ):
        assert failure(response) == (404, "NOT_FOUND")
    assert failure(create(second, lines=lines)) == (422, "PROMO_INVALID")
    assert rows(db, "SELECT * FROM promo_codes") == before


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", "/promos", None),
        ("POST", "/promos", NEW),
        ("PATCH", "/promos/promo", {"max_uses": 1}),
        ("DELETE", "/promos/promo", None),
    ],
)
def test_promo_routes_need_a_session_and_the_apps_origin(
    client: TestClient, signed_in: TestClient, method: str, path: str, body: dict | None
) -> None:
    def send(sender: TestClient, origin: str) -> Any:
        return sender.request(method, "/api" + path, json=body, headers={"Origin": origin})

    assert failure(send(client, "http://localhost:5173")) == (401, "NOT_SIGNED_IN")
    if method != "GET":
        assert failure(send(signed_in, "https://evil.test")) == (403, "BAD_ORIGIN")


def test_a_quote_and_its_order_use_the_code_and_only_the_order_claims_it(
    shop: TestClient, db: Database
) -> None:
    save(db, promo())
    body = CART | {"promo_code": " save5 ", "discount_percent": 10}

    quoted = shop.post("/api/cart/quote", json=body).json()
    assert used(db) == 0
    created = create(shop, **body).json()

    assert quoted["totals"] == created["totals"]
    assert quoted["totals"] == quoted["totals"] | {
        "discount_cents": 200,
        "promo_code": "SAVE5",
        "promo_cents": 500,
        "total_cents": 1300,
    }
    assert used(db) == 1
    assert rows(db, "SELECT promo_code_id, promo_code FROM orders") == [("promo", "SAVE5")]


def test_an_empty_code_is_no_code(shop: TestClient, db: Database) -> None:
    save(db, promo())

    assert create(shop, promo_code="  ").json()["totals"]["promo_code"] is None
    assert used(db) == 0


@pytest.mark.parametrize(
    ("terms", "code"),
    [
        ({"code": "OTHER"}, "PROMO_INVALID"),
        ({"active": 0}, "PROMO_INVALID"),
        (PAST, "PROMO_INVALID"),
        (FUTURE, "PROMO_INVALID"),
        ({"min_spend_cents": 2001}, "PROMO_INVALID"),
        ({"max_uses": 2, "used_count": 2}, "PROMO_USED_UP"),
    ],
)
def test_a_code_that_cannot_be_used_creates_no_order(
    shop: TestClient, db: Database, terms: dict[str, Param], code: str
) -> None:
    save(db, promo(**terms))
    before = used(db)

    quoted, response = shop.post("/api/cart/quote", json=CART).json(), create(shop)

    [problem] = quoted["problems"]
    assert (quoted["totals"], problem["code"]) == (None, code)
    assert failure(response) == (422, code)
    assert response.json()["error"]["message"] == problem["message"]
    assert used(db) == before
    assert rows(db, "SELECT count(*) FROM orders") == [(0,)]


def test_repeating_the_order_that_took_the_last_use_returns_it(
    shop: TestClient, db: Database
) -> None:
    save(db, promo(max_uses=1))

    first, again, other = create(shop), create(shop), create(shop, key="other")

    assert (first.status_code, again.status_code) == (201, 201)
    assert first.json() == again.json()
    assert failure(other) == (422, "PROMO_USED_UP")
    assert used(db) == 1


class RacingDatabase(Database):
    """Runs `rival` just before the first batch that contains `sql`."""

    def __init__(self, binding: Any, sql: str, rival: Callable[[], Any]) -> None:
        super().__init__(binding)
        self.sql = sql
        self.rival: Callable[[], Any] | None = rival

    async def batch(self, statements: Sequence[Statement]) -> list[Result]:
        if self.rival and any(self.sql in statement.sql for statement in statements):
            rival, self.rival = self.rival, None
            await asyncio.to_thread(rival)
        return await super().batch(statements)


BEFORE_QUOTE = "FROM promo_codes WHERE owner_id = ? AND code = ?"
BEFORE_WRITE = "INSERT INTO orders"


def race(app: FastAPI, db: Database, sql: str, rival: Callable[[], Any]) -> None:
    """Make the next request lose to `rival`, which itself sees the plain database."""

    async def plain_db() -> Database:
        return db

    def run_rival() -> None:
        app.dependency_overrides[get_db] = plain_db
        rival()

    racing = RacingDatabase(db._binding, sql, run_rival)

    async def racing_db() -> Database:
        return racing

    app.dependency_overrides[get_db] = racing_db


def test_two_orders_at_once_cannot_both_take_the_last_use(
    app: FastAPI, shop: TestClient, db: Database
) -> None:
    save(db, promo(max_uses=3, used_count=2))
    first = []
    race(app, db, BEFORE_WRITE, lambda: first.append(create(shop, key="first")))

    second = create(shop, key="second")

    assert first[0].status_code == 201
    assert failure(second) == (422, "PROMO_USED_UP")
    assert used(db) == 3
    assert rows(db, "SELECT count(*), max(next_order_no) FROM orders, owners") == [(1, 2)]


@pytest.mark.parametrize("moment", [BEFORE_QUOTE, BEFORE_WRITE])
@pytest.mark.parametrize("max_uses", [1, None])
def test_one_order_sent_twice_at_once_takes_one_use(
    app: FastAPI, shop: TestClient, db: Database, moment: str, max_uses: int | None
) -> None:
    save(db, promo(max_uses=max_uses))
    first = []
    race(app, db, moment, lambda: first.append(create(shop)))

    second = create(shop)

    assert (first[0].status_code, second.status_code) == (201, 201)
    assert first[0].json() == second.json()
    assert used(db) == 1
    assert rows(db, "SELECT count(*) FROM orders") == [(1,)]


def test_a_code_deactivated_just_before_the_order_is_saved_is_refused(
    app: FastAPI, shop: TestClient, db: Database
) -> None:
    save(db, promo())
    race(app, db, BEFORE_WRITE, lambda: shop.delete("/api/promos/promo"))

    assert failure(create(shop)) == (422, "PROMO_INVALID")
    assert used(db) == 0
    assert rows(db, "SELECT (SELECT count(*) FROM orders), next_order_no FROM owners") == [(0, 1)]


def test_a_limit_lowered_during_an_edit_race_is_refused(
    app: FastAPI, shop: TestClient, db: Database
) -> None:
    save(db, promo(max_uses=5))
    race(app, db, "UPDATE promo_codes SET max_uses", lambda: (create(shop), create(shop, "two")))

    assert failure(shop.patch("/api/promos/promo", json={"max_uses": 1})) == (422, "VALIDATION")
    assert rows(db, "SELECT max_uses, used_count FROM promo_codes") == [(5, 2)]


def test_cancelling_returns_the_use_once(shop: TestClient, db: Database) -> None:
    save(db, promo(max_uses=2), promo(id="spare", code="SPARE", used_count=4))
    create(shop, key="kept")
    order_id = create(shop, key="cancelled").json()["id"]
    assert failure(create(shop, key="next")) == (422, "PROMO_USED_UP")

    for _ in range(2):
        assert cancel(shop, order_id).json()["status"] == "cancelled"
        assert used(db) == 1

    assert create(shop, key="next").status_code == 201
    assert rows(db, "SELECT used_count FROM promo_codes WHERE id = 'spare'") == [(4,)]


def test_two_cancels_at_once_return_one_use(app: FastAPI, shop: TestClient, db: Database) -> None:
    save(db, promo())
    create(shop, key="kept")
    order_id = create(shop, key="cancelled").json()["id"]
    race(app, db, "status = 'cancelled'", lambda: cancel(shop, order_id))

    assert cancel(shop, order_id).status_code == 200
    assert used(db) == 1


def test_cancelling_returns_the_use_of_a_deactivated_code(shop: TestClient, db: Database) -> None:
    save(db, promo())
    order_id = create(shop).json()["id"]
    shop.delete("/api/promos/promo")

    cancel(shop, order_id)

    assert used(db) == 0


def test_cancelling_an_order_without_a_code_returns_nothing(shop: TestClient, db: Database) -> None:
    save(db, promo(used_count=1))
    order_id = create(shop, promo_code=None).json()["id"]

    assert cancel(shop, order_id).status_code == 200
    assert used(db) == 1


@pytest.mark.parametrize(
    ("status", "attempts", "code"),
    [
        ("paid", [], (409, "ORDER_NOT_PENDING")),
        ("pending", [attempt()], (502, "PAYMENT_UNCERTAIN")),
    ],
)
def test_an_order_that_cannot_be_cancelled_keeps_its_use(
    shop: TestClient,
    open_shop: OpenShop,
    db: Database,
    status: str,
    attempts: list,
    code: tuple[int, str],
) -> None:
    second = open_shop(id="second")
    used_code = {"promo_code_id": "promo", "promo_code": "SAVE5"}
    save(db, promo(used_count=1), order(status=status, **used_code), *attempts)

    assert failure(cancel(shop, "order")) == code
    assert failure(cancel(second, "order")) == (404, "NOT_FOUND")
    assert used(db) == 1


def test_paying_keeps_the_use(shop: TestClient, db: Database) -> None:
    save(db, promo(value=2000))
    created = create(shop).json()

    paid = shop.post(f"/api/orders/{created['id']}/pay/none").json()

    assert (paid["status"], paid["totals"]["total_cents"]) == ("paid", 0)
    assert failure(cancel(shop, created["id"])) == (409, "ORDER_NOT_PENDING")
    assert used(db) == 1
