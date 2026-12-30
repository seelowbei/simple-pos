import asyncio
from collections.abc import Callable
from typing import Any

import pytest
from fake_stripe import READY, FakeStripe, stripe_settings
from fastapi import FastAPI
from fastapi.routing import iter_route_contexts
from fastapi.testclient import TestClient
from rows import item, membership, promo, session, user
from test_contract import spec_endpoints, without_names
from test_fastapi_rules import calls

from app import dependencies
from app.config import Settings
from app.db.database import Database, Statement
from app.main import create_app
from app.services.sessions import hash_session_id

type OpenShop = Callable[..., TestClient]

PUBLIC = "public"
PERSON = "person"
MEMBER = "member"
OWNER = "owner"

LEVELS = {
    ("GET", "/health"): PUBLIC,
    ("GET", "/auth/google/login"): PUBLIC,
    ("GET", "/auth/google/callback"): PUBLIC,
    ("POST", "/auth/demo"): PUBLIC,
    ("GET", "/public/invoice"): PUBLIC,
    ("POST", "/public/invoice/email"): PUBLIC,
    ("POST", "/webhooks/stripe"): PUBLIC,
    ("POST", "/auth/logout"): PERSON,
    ("POST", "/auth/logout-everywhere"): PERSON,
    ("GET", "/me"): PERSON,
    ("DELETE", "/me"): PERSON,
    ("POST", "/me/invitations/{invitation_id}/accept"): PERSON,
    ("POST", "/me/invitations/{invitation_id}/decline"): PERSON,
    ("PUT", "/me/shop"): PERSON,
    ("POST", "/me/shops"): PERSON,
    ("DELETE", "/me/shops/{shop_id}"): PERSON,
    ("GET", "/items"): MEMBER,
    ("GET", "/images/{image_id}"): MEMBER,
    ("POST", "/cart/quote"): MEMBER,
    ("POST", "/orders"): MEMBER,
    ("GET", "/orders/{order_id}"): MEMBER,
    ("POST", "/orders/{order_id}/cancel"): MEMBER,
    ("POST", "/orders/{order_id}/pay/cash"): MEMBER,
    ("POST", "/orders/{order_id}/pay/paynow"): MEMBER,
    ("POST", "/orders/{order_id}/pay/none"): MEMBER,
    ("POST", "/orders/{order_id}/confirm-paynow"): MEMBER,
    ("POST", "/orders/{order_id}/payment-check"): MEMBER,
    ("GET", "/settings/payments"): MEMBER,
    ("POST", "/items"): OWNER,
    ("PATCH", "/items/{item_id}"): OWNER,
    ("DELETE", "/items/{item_id}"): OWNER,
    ("PUT", "/items/{item_id}/image"): OWNER,
    ("DELETE", "/items/{item_id}/image"): OWNER,
    ("GET", "/promos"): OWNER,
    ("POST", "/promos"): OWNER,
    ("PATCH", "/promos/{promo_id}"): OWNER,
    ("DELETE", "/promos/{promo_id}"): OWNER,
    ("GET", "/orders"): OWNER,
    ("POST", "/orders/{order_id}/refunds/quote"): OWNER,
    ("POST", "/orders/{order_id}/refunds"): OWNER,
    ("GET", "/settings"): OWNER,
    ("PATCH", "/settings"): OWNER,
    ("PUT", "/settings/paynow"): OWNER,
    ("GET", "/reports/sales"): OWNER,
    ("GET", "/team"): OWNER,
    ("POST", "/team/invitations"): OWNER,
    ("POST", "/team/invitations/{invitation_id}/resend"): OWNER,
    ("DELETE", "/team/invitations/{invitation_id}"): OWNER,
    ("DELETE", "/team/members/{user_id}"): OWNER,
}
DEPENDENCIES = [
    (dependencies.get_current_owner, OWNER),
    (dependencies.get_current_member, MEMBER),
    (dependencies.get_current_user, PERSON),
]
SPEC_LEVELS = {"P": PUBLIC, "Signature": PUBLIC, "S": PERSON, "M": MEMBER, "O": OWNER}

CART = {"lines": [{"item_id": "item", "qty": 2}], "discount_percent": 10, "promo_code": "SAVE5"}


def routes(*levels: str) -> list[tuple[str, str]]:
    return [route for route, level in LEVELS.items() if level in levels]


def ask(client: TestClient, method: str, path: str) -> tuple[int, str]:
    response = client.request(method, "/api" + without_names(path).replace("{}", "any"))
    return response.status_code, response.json()["error"]["code"]


def save(db: Database, *statements: Statement) -> None:
    asyncio.run(db.batch(statements))


def everything(db: Database) -> list[str]:
    return list(db._binding.connection.iterdump())


@pytest.fixture
def sign_in_as(app: FastAPI, db: Database) -> Callable[..., TestClient]:
    """Save a session with these values and return a client that uses it."""

    def sign_in_as(name: str, **values: Any) -> TestClient:
        save(db, session(id_hash=hash_session_id(name), **values))
        return TestClient(
            app,
            raise_server_exceptions=False,
            headers={"Origin": "http://localhost:5173"},
            cookies={"session": name},
        )

    return sign_in_as


@pytest.fixture
def cashier(open_shop: OpenShop, sign_in_as: Callable[..., TestClient], db: Database) -> TestClient:
    """A cashier of a shop with one item, a promo code and its own PayNow QR."""
    open_shop(id="shop", paynow_type="uen", paynow_value="00000000X", paynow_name="TEST SHOP")
    save(
        db,
        item(owner_id="shop", price_cents=1000),
        promo(owner_id="shop"),
        user(id="helper", google_sub="helper", email="helper@example.test"),
        membership(shop_id="shop", user_id="helper", role="cashier"),
    )
    return sign_in_as("helper", user_id="helper", shop_id="shop")


@pytest.fixture
def demo_cashier(
    app: FastAPI, open_shop: OpenShop, sign_in_as: Callable[..., TestClient], stripe: FakeStripe
) -> TestClient:
    async def settings() -> Settings:
        return stripe_settings(demo_paynow_type="uen", demo_paynow_value="00000000X")

    app.dependency_overrides[dependencies.get_settings] = settings
    open_shop(id="demo", **READY)
    return sign_in_as("demo", user_id=None, shop_id="demo", demo_role="cashier")


def test_every_route_has_its_listed_level() -> None:
    found = {}
    for route in iter_route_contexts(create_app().routes):
        if dependant := getattr(route, "dependant", None):
            used = set(calls(dependant))
            level = next((level for call, level in DEPENDENCIES if call in used), PUBLIC)
            for method in route.methods:
                found[method, route.path.removeprefix("/api")] = level

    assert found == LEVELS


def test_the_levels_match_the_spec() -> None:
    documented = {
        (method, without_names(path)): SPEC_LEVELS[access]
        for (method, path), access in spec_endpoints().items()
    }

    assert {(m, without_names(path)): level for (m, path), level in LEVELS.items()} == documented


@pytest.mark.parametrize(("method", "path"), routes(OWNER))
def test_a_cashier_is_refused_by_every_owner_route(
    cashier: TestClient, db: Database, method: str, path: str
) -> None:
    before = everything(db)

    assert ask(cashier, method, path) == (403, "OWNER_ONLY")
    assert everything(db) == before


@pytest.mark.parametrize(("method", "path"), routes(OWNER))
def test_a_demo_cashier_is_refused_by_every_owner_route(
    demo_cashier: TestClient, method: str, path: str
) -> None:
    assert ask(demo_cashier, method, path) == (403, "OWNER_ONLY")


@pytest.mark.parametrize(("method", "path"), routes(MEMBER, OWNER))
def test_a_removed_cashier_is_refused_by_every_shop_route(
    cashier: TestClient, db: Database, method: str, path: str
) -> None:
    assert cashier.get("/api/items").status_code == 200
    save(db, Statement("DELETE FROM memberships WHERE user_id = 'helper'"))

    assert ask(cashier, method, path) == (403, "NO_SHOP")
    assert cashier.get("/api/me").json()["shop"] is None


@pytest.mark.parametrize(("method", "path"), routes(PERSON, MEMBER, OWNER))
def test_every_session_route_needs_a_session(client: TestClient, method: str, path: str) -> None:
    client.headers["Origin"] = "http://localhost:5173"

    assert ask(client, method, path) == (401, "NOT_SIGNED_IN")


@pytest.mark.parametrize(
    ("method", "path"), [route for route in routes(PERSON, MEMBER, OWNER) if route[0] != "GET"]
)
def test_every_change_by_a_cashier_needs_our_origin(
    cashier: TestClient, method: str, path: str
) -> None:
    cashier.headers["Origin"] = "https://other.example.test"

    assert ask(cashier, method, path) == (403, "BAD_ORIGIN")


def new_order(client: TestClient, cart: dict = CART) -> str:
    [listed] = client.get("/api/items").json()
    assert listed["name"] == "Kopi O"
    assert client.post("/api/cart/quote", json=cart).json()["problems"] == []
    created = client.post("/api/orders", json=cart, headers={"Idempotency-Key": "key"})
    assert created.status_code == 201, created.text
    return f"/api/orders/{created.json()['id']}"


def assert_paid(client: TestClient, order: str, method: str) -> None:
    saved = client.get(order).json()
    assert (saved["status"], saved["payment_method"]) == ("paid", method)
    assert "/invoice#" in saved["invoice"]["url"]


def test_a_cashier_sells_for_cash_with_a_discount_and_a_promo_code(cashier: TestClient) -> None:
    order = new_order(cashier)

    paid = cashier.post(f"{order}/pay/cash", json={"received_cents": 2000})

    assert (paid.status_code, paid.json()["totals"]["total_cents"]) == (200, 1300)
    assert_paid(cashier, order, "cash")


def test_a_cashier_sells_with_the_shops_own_qr(cashier: TestClient) -> None:
    assert cashier.get("/api/settings/payments").json()["paynow"] is not None
    order = new_order(cashier)

    assert cashier.post(f"{order}/pay/paynow", json={"method": "system"}).status_code == 200
    assert cashier.post(f"{order}/confirm-paynow").status_code == 200
    assert_paid(cashier, order, "paynow_manual")


def test_a_cashier_completes_a_free_order(cashier: TestClient, db: Database) -> None:
    save(db, Statement("UPDATE promo_codes SET value = 2000"))
    order = new_order(cashier)

    assert cashier.post(f"{order}/pay/none").status_code == 200
    assert_paid(cashier, order, "none")


def test_a_demo_cashier_sells_with_stripe(
    demo_cashier: TestClient, db: Database, stripe: FakeStripe
) -> None:
    save(db, item(owner_id="demo", price_cents=1000))
    order = new_order(demo_cashier, {"lines": CART["lines"]})

    assert demo_cashier.post(f"{order}/pay/paynow", json={"method": "stripe"}).status_code == 200
    [payment] = stripe.payments.values()
    stripe.succeed(payment)
    assert demo_cashier.post(f"{order}/payment-check").status_code == 200
    assert_paid(demo_cashier, order, "paynow_stripe")


def test_a_cashier_cancels_an_unpaid_order(cashier: TestClient) -> None:
    order = new_order(cashier)

    assert cashier.post(f"{order}/cancel").json()["status"] == "cancelled"


def sold_by(client: TestClient, order: str) -> str | None:
    return client.get(order).json()["sold_by"]


def test_only_the_owner_sees_who_sold(
    cashier: TestClient, sign_in_as: Callable[..., TestClient], db: Database
) -> None:
    owner = sign_in_as("owner", user_id="user-shop", shop_id="shop")
    order = new_order(cashier)
    paid = cashier.post(f"{order}/pay/cash", json={"received_cents": 2000}).json()

    assert paid["sold_by"] is None
    assert sold_by(cashier, order) is None
    assert sold_by(owner, order) == "helper@example.test"
    [listed] = owner.get("/api/orders").json()["orders"]
    assert listed["sold_by"] == "helper@example.test"


def test_the_seller_is_who_created_the_order_not_who_took_payment(
    cashier: TestClient, sign_in_as: Callable[..., TestClient], db: Database
) -> None:
    owner = sign_in_as("owner", user_id="user-shop", shop_id="shop")
    order = new_order(cashier)

    paid = owner.post(f"{order}/pay/cash", json={"received_cents": 2000}).json()

    assert (paid["status"], paid["sold_by"]) == ("paid", "helper@example.test")


def test_a_removed_cashiers_sales_keep_their_name(
    cashier: TestClient, sign_in_as: Callable[..., TestClient], db: Database
) -> None:
    owner = sign_in_as("owner", user_id="user-shop", shop_id="shop")
    order = new_order(cashier)

    save(db, Statement("DELETE FROM memberships WHERE user_id = 'helper'"))
    assert sold_by(owner, order) == "helper@example.test"

    save(db, Statement("DELETE FROM users WHERE id = 'helper'"))
    assert sold_by(owner, order) is None


def test_an_invoice_never_shows_who_sold(cashier: TestClient) -> None:
    order = new_order(cashier)
    paid = cashier.post(f"{order}/pay/cash", json={"received_cents": 2000}).json()
    token = paid["invoice"]["url"].split("#")[1]

    invoice = cashier.get("/api/public/invoice", headers={"X-Invoice-Token": token})

    assert invoice.status_code == 200
    assert "sold_by" not in invoice.text
    assert "helper" not in invoice.text


def test_a_demo_sale_has_no_seller(demo_cashier: TestClient, db: Database) -> None:
    save(db, item(owner_id="demo", price_cents=1000))
    order = new_order(demo_cashier, {"lines": CART["lines"]})

    [saved] = asyncio.run(db.fetch_all(Statement("SELECT sold_by_user_id FROM orders")))
    assert saved["sold_by_user_id"] is None
    assert sold_by(demo_cashier, order) is None
