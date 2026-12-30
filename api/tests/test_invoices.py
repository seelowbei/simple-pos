import asyncio
from collections.abc import Callable
from typing import Any

import pytest
from fastapi.testclient import TestClient
from rows import invoice, item, order, order_line, owner, promo, refund, refund_line

from app.db.database import Database, Param, Statement

TOKEN = "a-token-that-only-the-customer-has"


def save(db: Database, *statements: Statement) -> None:
    asyncio.run(db.batch(statements))


def open_invoice(client: TestClient, token: str = TOKEN) -> Any:
    return client.get("/api/public/invoice", headers={"X-Invoice-Token": token})


def paid_order(**values: Param) -> Statement:
    paid = {"status": "paid", "payment_method": "cash", "paid_at": "2026-01-01T00:05:00Z"}
    return order(**paid | values)


def test_an_invoice_shows_the_whole_sale(client: TestClient, db: Database) -> None:
    save(
        db,
        owner(gst_registered=1, gst_reg_no="M90000001A", shop_address="1 Test Road"),
        item(),
        item(id="item-2"),
        promo(),
        paid_order(
            subtotal_cents=5000,
            discount_percent=10,
            discount_cents=500,
            promo_code_id="promo",
            promo_code="SAVE5",
            promo_cents=500,
            total_cents=4000,
            gst_registered=1,
            gst_reg_no="M90000001A",
            shop_address="1 Test Road",
            gst_rate_bp=900,
            gst_cents=330,
            refunded_cents=1000,
            refunded_gst_cents=83,
        ),
        order_line(
            id="second", line_no=2, item_id="item-2", name="Teh", unit_price_cents=1000, qty=4
        ),
        order_line(),
        invoice(token=TOKEN, invoice_no=12, issued_at="2026-01-01T00:05:00Z", email_count=1),
        refund(gst_cents=41),
        refund(
            id="refund-2",
            refund_no=2,
            idempotency_key="two",
            gst_cents=42,
            created_at="2026-01-02T00:00:00Z",
        ),
    )

    response = open_invoice(client)

    assert response.status_code == 200, response.text
    assert response.json() == {
        "invoice_no": "INV-000012",
        "issued_at": "2026-01-01T00:05:00Z",
        "is_demo_shop": False,
        "shop_name": "Kopi Shop",
        "shop_address": "1 Test Road",
        "gst_registered": True,
        "gst_reg_no": "M90000001A",
        "lines": [
            {"name": "Kopi O", "unit_price_cents": 500, "qty": 2, "amount_cents": 1000},
            {"name": "Teh", "unit_price_cents": 1000, "qty": 4, "amount_cents": 4000},
        ],
        "totals": {
            "subtotal_cents": 5000,
            "discount_percent": 10,
            "discount_cents": 500,
            "promo_code": "SAVE5",
            "promo_cents": 500,
            "total_cents": 4000,
            "gst_rate_bp": 900,
            "gst_cents": 330,
        },
        "payment_method": "cash",
        "refunds": [
            {"created_at": "2026-01-01T00:00:00Z", "amount_cents": 500, "gst_cents": 41},
            {"created_at": "2026-01-02T00:00:00Z", "amount_cents": 500, "gst_cents": 42},
        ],
        "emails_left": 2,
    }


def test_an_invoice_holds_no_private_data(client: TestClient, db: Database) -> None:
    save(
        db,
        owner(
            id="private-owner",
            google_sub="private-sub",
            email="private@example.test",
            stripe_account_id="private-stripe",
            paynow_value="private-paynow",
            paynow_name="private-name",
        ),
        item(id="private-item", owner_id="private-owner", sku="private-sku"),
        paid_order(
            id="private-order",
            owner_id="private-owner",
            order_no=987654,
            idempotency_key="private-key",
            request_hash="private-hash",
            cash_received_cents=7654321,
            change_cents=7653321,
        ),
        order_line(id="private-line", order_id="private-order", item_id="private-item"),
        invoice(
            id="private-invoice", owner_id="private-owner", order_id="private-order", token=TOKEN
        ),
        refund(
            id="private-refund",
            owner_id="private-owner",
            order_id="private-order",
            reason="private-reason",
        ),
        refund_line(
            id="private-refund-line", refund_id="private-refund", order_line_id="private-line"
        ),
    )

    body = open_invoice(client).text

    assert "INV-000001" in body
    for secret in ("private", TOKEN, "987654", "7654321", "7653321"):
        assert secret not in body


def test_an_invoice_keeps_the_details_from_the_sale(client: TestClient, db: Database) -> None:
    save(
        db,
        owner(
            shop_name="New name",
            shop_address="New address",
            gst_registered=1,
            gst_reg_no="M90000001A",
        ),
        item(name="New item", price_cents=999),
        paid_order(),
        order_line(),
        invoice(token=TOKEN),
    )

    shown = open_invoice(client).json()

    assert (shown["shop_name"], shown["shop_address"]) == ("Kopi Shop", None)
    assert (shown["gst_registered"], shown["gst_reg_no"]) == (False, None)
    assert (shown["totals"]["gst_rate_bp"], shown["totals"]["gst_cents"]) == (None, 0)
    assert [(line["name"], line["unit_price_cents"]) for line in shown["lines"]] == [
        ("Kopi O", 500)
    ]
    assert (shown["refunds"], shown["emails_left"]) == ([], 3)


@pytest.mark.parametrize(
    ("total", "path", "body", "method"),
    [(1000, "cash", {"received_cents": 1000}, "cash"), (0, "none", None, "none")],
)
def test_paying_an_order_opens_its_invoice_without_signing_in(
    signed_in: TestClient,
    client: TestClient,
    db: Database,
    total: int,
    path: str,
    body: dict | None,
    method: str,
) -> None:
    save(db, item(), order(subtotal_cents=total, total_cents=total), order_line(net_cents=total))
    paid = signed_in.post(f"/api/orders/order/pay/{path}", json=body).json()

    response = open_invoice(client, paid["invoice"]["url"].split("#")[1])

    shown = response.json()
    assert response.status_code == 200, response.text
    assert shown["invoice_no"] == paid["invoice"]["invoice_no"]
    assert (shown["payment_method"], shown["totals"]) == (method, paid["totals"])


def test_an_invoice_keeps_its_promo_code_after_the_code_is_deactivated(
    signed_in: TestClient, client: TestClient, db: Database
) -> None:
    save(db, item(price_cents=500))
    code = {"code": "SAVE15", "type": "percent", "value": 15}
    promo_id = signed_in.post("/api/promos", json=code).json()["id"]
    cart = {
        "lines": [{"item_id": "item", "qty": 2}],
        "discount_percent": 10,
        "promo_code": "save15",
    }
    created = signed_in.post("/api/orders", json=cart, headers={"Idempotency-Key": "key"}).json()
    paid = signed_in.post(f"/api/orders/{created['id']}/pay/cash", json={"received_cents": 1000})
    assert signed_in.delete(f"/api/promos/{promo_id}").json()["status"] == "inactive"

    shown = open_invoice(client, paid.json()["invoice"]["url"].split("#")[1]).json()

    assert shown["totals"] == {
        "subtotal_cents": 1000,
        "discount_percent": 10,
        "discount_cents": 100,
        "promo_code": "SAVE15",
        "promo_cents": 135,
        "total_cents": 765,
        "gst_rate_bp": None,
        "gst_cents": 0,
    }


def test_a_demo_shop_invoice_has_no_emails_left(
    open_shop: Callable[..., TestClient], client: TestClient, db: Database
) -> None:
    open_shop(is_demo=1)
    save(db, paid_order(), invoice(token=TOKEN))

    shown = open_invoice(client).json()

    assert (shown["is_demo_shop"], shown["emails_left"]) == (True, 0)


def test_a_token_opens_only_its_own_invoice(client: TestClient, db: Database) -> None:
    for number, shop in enumerate(("one", "two"), start=1):
        save(
            db,
            owner(id=shop, google_sub=shop),
            item(id=shop, owner_id=shop),
            paid_order(id=shop, owner_id=shop, shop_name=shop),
            order_line(id=shop, order_id=shop, item_id=shop, name=shop),
            invoice(id=shop, owner_id=shop, order_id=shop, invoice_no=number, token=f"t-{shop}"),
            refund(id=shop, owner_id=shop, order_id=shop, amount_cents=number),
        )

    shown = open_invoice(client, "t-two").json()

    assert (shown["invoice_no"], shown["shop_name"]) == ("INV-000002", "two")
    assert [line["name"] for line in shown["lines"]] == ["two"]
    assert [row["amount_cents"] for row in shown["refunds"]] == [2]


@pytest.mark.parametrize(
    "token", ["unknown", "", TOKEN.upper(), TOKEN[:-1], "%", "' OR 1=1 --", "order", "INV-000001"]
)
def test_a_wrong_token_is_not_found(client: TestClient, db: Database, token: str) -> None:
    save(db, owner(), paid_order(), invoice(token=TOKEN))

    response = open_invoice(client, token)

    assert response.status_code == 404
    assert response.json() == {
        "error": {"code": "NOT_FOUND", "message": "This invoice was not found."}
    }


def test_a_token_that_is_too_long_is_refused(client: TestClient) -> None:
    response = open_invoice(client, "a" * 101)

    assert (response.status_code, response.json()["error"]["code"]) == (422, "VALIDATION")
