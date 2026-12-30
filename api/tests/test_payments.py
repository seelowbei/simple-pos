import asyncio
from typing import Any

import pytest
from fastapi.testclient import TestClient
from rows import attempt, order, owner

from app.db import payment_attempts
from app.db.database import Database, Param, Statement
from app.domain.errors import ErrorCode
from app.domain.order import Order
from app.errors import AppError
from app.services.payments import mark_paid


def save(db: Database, *statements: Statement) -> None:
    asyncio.run(db.batch(statements))


def rows(db: Database, sql: str, *params: Param) -> list[tuple]:
    found = asyncio.run(db.fetch_all(Statement(sql, params)))
    return [tuple(row.values()) for row in found]


def failure(response: Any) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


def pay_cash(client: TestClient, received_cents: int = 1000, order_id: str = "order") -> Any:
    path = f"/api/orders/{order_id}/pay/cash"
    return client.post(path, json={"received_cents": received_cents})


def pay_none(client: TestClient) -> Any:
    return client.post("/api/orders/order/pay/none")


def pay_stripe(db: Database, attempt_id: str = "attempt") -> Order:
    return asyncio.run(mark_paid(db, "owner", "order", "paynow_stripe", attempt_id=attempt_id))


FREE = {"subtotal_cents": 0, "total_cents": 0}


@pytest.mark.parametrize(("received", "change"), [(1000, 0), (5000, 4000)])
def test_cash_pays_the_order_and_creates_its_invoice(
    signed_in: TestClient, db: Database, received: int, change: int
) -> None:
    save(db, order())

    response = pay_cash(signed_in, received)

    paid = response.json()
    assert response.status_code == 200, response.text
    assert (paid["status"], paid["payment_method"]) == ("paid", "cash")
    assert (paid["cash_received_cents"], paid["change_cents"]) == (received, change)
    [(token, email_count)] = rows(db, "SELECT token, email_count FROM invoices")
    assert paid["invoice"] == {
        "invoice_no": "INV-000001",
        "issued_at": paid["paid_at"],
        "url": f"http://localhost:5173/invoice#{token}",
    }
    assert (len(token), email_count) == (27, 0)
    assert rows(db, "SELECT next_invoice_no FROM owners") == [(2,)]
    assert signed_in.get("/api/orders/order").json() == paid


def test_too_little_cash_changes_nothing(signed_in: TestClient, db: Database) -> None:
    save(db, order())

    assert failure(pay_cash(signed_in, 999)) == (422, "CASH_TOO_LOW")
    assert rows(db, "SELECT status, cash_received_cents FROM orders") == [("pending", None)]
    assert rows(db, "SELECT count(*) FROM invoices") == [(0,)]


@pytest.mark.parametrize("received", [2000, 5000, 1])
def test_a_repeated_cash_payment_returns_the_first(
    signed_in: TestClient, db: Database, received: int
) -> None:
    save(db, order())
    first = pay_cash(signed_in, 2000)

    again = pay_cash(signed_in, received)

    assert (again.status_code, again.json()) == (200, first.json())
    assert rows(db, "SELECT count(*), next_invoice_no FROM invoices, owners") == [(1, 2)]


def test_a_free_order_is_paid_without_a_payment(signed_in: TestClient, db: Database) -> None:
    save(db, order(**FREE))

    first, second = pay_none(signed_in), pay_none(signed_in)

    assert first.status_code == 200, first.text
    assert (first.json()["status"], first.json()["payment_method"]) == ("paid", "none")
    assert first.json()["invoice"]["invoice_no"] == "INV-000001"
    assert first.json()["cash_received_cents"] is None
    assert second.json() == first.json()
    assert rows(db, "SELECT count(*) FROM invoices") == [(1,)]


def test_an_order_with_a_total_needs_a_payment(signed_in: TestClient, db: Database) -> None:
    save(db, order())

    assert failure(pay_none(signed_in)) == (422, "VALIDATION")
    assert rows(db, "SELECT status FROM orders") == [("pending",)]


@pytest.mark.parametrize("pay", [pay_cash, pay_none])
@pytest.mark.parametrize(
    "saved",
    [{"status": "cancelled"}, {"status": "paid", "payment_method": "paynow_manual"}],
    ids=["cancelled", "paid another way"],
)
def test_an_order_that_is_not_unpaid_cannot_be_paid(
    signed_in: TestClient, db: Database, pay: Any, saved: dict[str, Param]
) -> None:
    save(db, order(**saved))

    assert failure(pay(signed_in)) == (409, "ORDER_NOT_PENDING")
    assert rows(db, "SELECT status, paid_at FROM orders") == [(saved["status"], None)]
    assert rows(db, "SELECT count(*) FROM invoices") == [(0,)]
    assert rows(db, "SELECT next_invoice_no FROM owners") == [(1,)]


@pytest.mark.parametrize("status", ["creating", "open", "failed"])
@pytest.mark.parametrize(("pay", "total"), [(pay_cash, {}), (pay_none, FREE)])
def test_an_attempt_started_while_paying_blocks_other_payments(
    signed_in: TestClient,
    db: Database,
    monkeypatch: pytest.MonkeyPatch,
    status: str,
    pay: Any,
    total: dict[str, Param],
) -> None:
    save(db, order(**total), attempt(status=status))

    async def none_yet(*args: Any, **values: Any) -> None:
        return None

    monkeypatch.setattr(payment_attempts, "find_live", none_yet)

    assert failure(pay(signed_in)) == (409, "PAYMENT_LIVE")
    assert rows(db, "SELECT o.status, a.status AS a FROM orders o, payment_attempts a") == [
        ("pending", status)
    ]
    assert rows(db, "SELECT next_invoice_no FROM owners") == [(1,)]


def test_a_closed_attempt_does_not_block_cash(signed_in: TestClient, db: Database) -> None:
    save(db, order(), attempt(status="cancelled"))

    assert pay_cash(signed_in).json()["status"] == "paid"


def test_invoice_numbers_count_paid_orders_only(signed_in: TestClient, db: Database) -> None:
    save(
        db,
        order(),
        order(id="two", order_no=2, idempotency_key="two"),
        order(id="three", order_no=3, idempotency_key="three"),
    )
    signed_in.post("/api/orders/order/cancel")

    numbers = [
        pay_cash(signed_in, order_id=order_id).json()["invoice"]["invoice_no"]
        for order_id in ("three", "two")
    ]

    assert numbers == ["INV-000001", "INV-000002"]


@pytest.mark.parametrize("status", ["creating", "open", "failed", "cancelled"])
def test_a_stripe_payment_settles_its_own_attempt(db: Database, status: str) -> None:
    save(db, owner(), order(), attempt(status=status))

    first, second = pay_stripe(db), pay_stripe(db)

    assert first == second
    assert (first.status, first.payment_method) == ("paid", "paynow_stripe")
    assert first.invoice is not None and first.payment_warnings == ()
    assert rows(db, "SELECT status FROM payment_attempts") == [("succeeded",)]
    assert rows(db, "SELECT count(*), next_invoice_no FROM invoices, owners") == [(1, 2)]


def test_a_stripe_payment_is_blocked_by_another_live_attempt(db: Database) -> None:
    save(db, owner(), order(), attempt(id="old", status="cancelled"), attempt())

    with pytest.raises(AppError) as error:
        pay_stripe(db, "old")

    assert error.value.code == ErrorCode.PAYMENT_LIVE
    assert rows(db, "SELECT status FROM payment_attempts ORDER BY id") == [
        ("open",),
        ("cancelled",),
    ]


def test_a_stripe_payment_after_cash_does_not_change_the_order(db: Database) -> None:
    save(db, owner(), order(), attempt(status="cancelled"))
    asyncio.run(mark_paid(db, "owner", "order", "cash"))

    with pytest.raises(AppError) as error:
        pay_stripe(db)

    assert error.value.code == ErrorCode.ORDER_NOT_PENDING
    assert rows(db, "SELECT payment_method FROM orders") == [("cash",)]
    assert rows(db, "SELECT count(*) FROM invoices") == [(1,)]
