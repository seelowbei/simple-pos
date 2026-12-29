import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.errors import CODES_BY_STATUS, STATUS_BY_CODE, ErrorCode
from app.main import create_app

API_SPEC = (Path(__file__).parents[2] / "docs/spec/api.md").read_text()
SPEC = create_app().openapi()
OPERATIONS = {
    (method.upper(), path.removeprefix("/api")): operation
    for path, methods in SPEC["paths"].items()
    for method, operation in methods.items()
}

CART = {"lines": [{"item_id": "item-1", "qty": 2}], "discount_percent": 10, "promo_code": "SAVE5"}
REFUND_LINES = {"lines": [{"line_id": "line-1", "qty": 1}]}
KEY = {"Idempotency-Key": "key-1"}
TOKEN = {"X-Invoice-Token": "token-1"}

# A valid request for each route that is not built yet. Remove a route here when it is built.
NOT_BUILT = {
    ("GET", "/auth/google/login"): {},
    ("GET", "/auth/google/callback"): {"params": {"code": "c", "state": "s"}},
    ("POST", "/auth/demo"): {},
    ("POST", "/auth/logout"): {},
    ("GET", "/me"): {},
    ("GET", "/items"): {},
    ("POST", "/items"): {"json": {"name": "Kopi O", "price_cents": 160}},
    ("PATCH", "/items/{item_id}"): {"json": {"sku": None, "active": True}},
    ("DELETE", "/items/{item_id}"): {},
    ("PUT", "/items/{item_id}/image"): {
        "content": b"\xff\xd8\xff",
        "headers": {"Content-Type": "image/jpeg"},
    },
    ("DELETE", "/items/{item_id}/image"): {},
    ("GET", "/images/{image_id}"): {},
    ("GET", "/promos"): {},
    ("POST", "/promos"): {
        "json": {
            "code": "save5",
            "type": "percent",
            "value": 5,
            "starts_on": "2027-01-01",
            "ends_on": "2027-01-01",
        }
    },
    ("PATCH", "/promos/{promo_id}"): {"json": {"max_uses": None, "ends_on": "2027-01-31"}},
    ("DELETE", "/promos/{promo_id}"): {},
    ("POST", "/cart/quote"): {"json": CART},
    ("POST", "/orders"): {"json": CART, "headers": KEY},
    ("GET", "/orders"): {"params": {"from": "2026-12-29", "to": "2026-12-29", "q": "ORD-000123"}},
    ("GET", "/orders/{order_id}"): {},
    ("POST", "/orders/{order_id}/cancel"): {},
    ("POST", "/orders/{order_id}/pay/cash"): {"json": {"received_cents": 2000}},
    ("POST", "/orders/{order_id}/pay/paynow"): {"json": {"method": "auto"}},
    ("POST", "/orders/{order_id}/pay/none"): {},
    ("POST", "/orders/{order_id}/confirm-paynow"): {},
    ("POST", "/orders/{order_id}/payment-check"): {},
    ("POST", "/orders/{order_id}/refunds/quote"): {"json": REFUND_LINES},
    ("POST", "/orders/{order_id}/refunds"): {
        "json": REFUND_LINES | {"reason": "Wrong item", "expected_cents": 160},
        "headers": KEY,
    },
    ("GET", "/settings"): {},
    ("PATCH", "/settings"): {"json": {"shop_name": "Test shop", "shop_address": None}},
    ("GET", "/settings/payments"): {},
    ("PUT", "/settings/paynow"): {
        "json": {
            "type": "uen",
            "value": "00000000X",
            "display_name": "TEST SHOP",
            "is_own_number": True,
        }
    },
    ("POST", "/stripe/connect"): {},
    ("DELETE", "/stripe/connect"): {},
    ("GET", "/reports/sales"): {"params": {"from": "2026-01-01", "to": "2027-01-01"}},
    ("GET", "/public/invoice"): {"headers": TOKEN},
    ("POST", "/public/invoice/email"): {"json": {"email": "a@example.test"}, "headers": TOKEN},
    ("POST", "/webhooks/stripe"): {"content": b"{}", "headers": {"Stripe-Signature": "t=1,v1=a"}},
}


def table_rows(heading: str) -> list[list[str]]:
    section = API_SPEC.split(heading, 1)[1].split("\n## ", 1)[0]
    rows = [line for line in section.splitlines() if line.startswith("| ")]
    return [[cell.strip() for cell in row.strip("|").split("|")] for row in rows[2:]]


def spec_endpoints() -> dict[tuple[str, str], str]:
    endpoints = {}
    for route, access, *_ in table_rows("# API and pages"):
        methods, path = route.strip("`").split(" /", 1)
        for method in methods.split(", "):
            endpoints[method, "/" + path.split("?")[0]] = access
    return endpoints


def without_names(path: str) -> str:
    return re.sub(r"\{\w+\}", "{}", path)


def codes(operation: dict) -> set[str]:
    return {
        code
        for response in operation["responses"].values()
        for code in re.findall(r"`(\w+)`", response["description"])
    }


def test_the_routes_match_the_spec() -> None:
    documented = {(method, without_names(path)) for method, path in spec_endpoints()}

    assert {(method, without_names(path)) for method, path in OPERATIONS} == documented
    assert len(documented) == len(OPERATIONS) > 30


def test_the_error_codes_match_the_spec() -> None:
    documented = {
        int(status): set(re.findall(r"`(\w+)`", names)) for status, names in table_rows("## Errors")
    }

    assert {status: set(names) for status, names in CODES_BY_STATUS.items()} == documented
    assert STATUS_BY_CODE.keys() == set(ErrorCode)


def test_session_routes_document_the_session_errors() -> None:
    access = {(m, without_names(path)): a for (m, path), a in spec_endpoints().items()}

    for (method, path), operation in OPERATIONS.items():
        has_session = access[method, without_names(path)] == "S"
        assert ("NOT_SIGNED_IN" in codes(operation)) == has_session, path
        assert ("BAD_ORIGIN" in codes(operation)) == (has_session and method != "GET"), path


def test_every_error_uses_the_standard_shape() -> None:
    assert "HTTPValidationError" not in SPEC["components"]["schemas"]
    for key, operation in OPERATIONS.items():
        for status, response in operation["responses"].items():
            if status >= "400":
                schema = response["content"]["application/json"]["schema"]
                assert schema == {"$ref": "#/components/schemas/ErrorOut"}, key


def has_schema(response: dict) -> bool:
    return bool(response.get("content", {}).get("application/json", {}).get("schema"))


def test_every_route_has_a_response_schema() -> None:
    no_json = {
        ("GET", "/auth/google/login"),
        ("GET", "/auth/google/callback"),
        ("POST", "/auth/logout"),
        ("GET", "/images/{image_id}"),
    }
    missing = {
        key
        for key, operation in OPERATIONS.items()
        for status, response in operation["responses"].items()
        if status < "400"
        and not response.get("content", {}).get("application/json", {}).get("schema")
    }

    assert missing == no_json


def test_the_unbuilt_list_names_real_routes() -> None:
    assert NOT_BUILT.keys() <= OPERATIONS.keys()


@pytest.mark.parametrize(("method", "path"), NOT_BUILT)
def test_unbuilt_routes_accept_a_valid_request_and_return_501(
    client: TestClient, method: str, path: str
) -> None:
    url = "/api" + re.sub(r"\{\w+\}", "id-1", path)

    response = client.request(method, url, **NOT_BUILT[method, path])

    assert response.status_code == 501, response.text
    assert response.json()["error"]["code"] == "NOT_IMPLEMENTED"


def lines(*quantities: int, same_item: bool = False) -> dict:
    return {
        "lines": [
            {"item_id": "item" if same_item else f"item-{n}", "qty": qty}
            for n, qty in enumerate(quantities)
        ]
    }


PROMO = {"type": "fixed", "value": 500}
PAYNOW = {"type": "uen", "value": "00000000X", "display_name": "SHOP", "is_own_number": True}


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("POST", "/cart/quote", CART | {"total_cents": 1}),
        ("POST", "/cart/quote", {"lines": [{"item_id": "a", "qty": 1, "unit_price_cents": 1}]}),
        ("POST", "/cart/quote", {"lines": []}),
        ("POST", "/cart/quote", lines(0)),
        ("POST", "/cart/quote", lines(1.0)),
        ("POST", "/cart/quote", lines(500, 500, same_item=True)),
        ("POST", "/cart/quote", lines(*[1] * 51)),
        ("POST", "/cart/quote", CART | {"discount_percent": 101}),
        ("POST", "/cart/quote", CART | {"discount_percent": 2.5}),
        ("POST", "/items", {"name": "Kopi", "price_cents": 1.0}),
        ("POST", "/items", {"name": "Kopi", "price_cents": "160"}),
        ("POST", "/items", {"name": "Kopi", "price_cents": True}),
        ("POST", "/items", {"name": "Kopi", "price_cents": 0}),
        ("POST", "/items", {"name": "Kopi", "price_cents": 100_001}),
        ("POST", "/items", {"name": "  ", "price_cents": 160}),
        ("PATCH", "/items/a", {"name": None}),
        ("PATCH", "/items/a", {"active": None}),
        ("POST", "/promos", PROMO | {"code": "A B"}),
        ("POST", "/promos", {"type": "percent", "value": 101}),
        ("POST", "/promos", PROMO | {"starts_on": "2027-01-02", "ends_on": "2027-01-01"}),
        ("PATCH", "/promos/a", {"type": "fixed"}),
        ("PATCH", "/promos/a", {"value": 5}),
        ("POST", "/orders/a/pay/cash", {"received_cents": -1}),
        ("POST", "/orders/a/pay/paynow", {"method": "stripe"}),
        ("POST", "/orders/a/refunds/quote", {"lines": [{"line_id": "a", "qty": 1}] * 2}),
        ("PATCH", "/settings", {"shop_name": None}),
        ("PUT", "/settings/paynow", PAYNOW | {"is_own_number": False}),
        ("PUT", "/settings/paynow", PAYNOW | {"display_name": "A" * 26}),
    ],
)
def test_bad_bodies_are_refused(client: TestClient, method: str, path: str, body: dict) -> None:
    response = client.request(method, "/api" + path, json=body)

    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "VALIDATION"


@pytest.mark.parametrize(
    "body",
    [
        lines(500, 499, same_item=True),
        lines(*[1] * 50),
        lines(*[1] * 60, same_item=True),
        {"lines": [{"item_id": "a", "qty": 1}]},
    ],
)
def test_carts_at_the_limits_are_accepted(client: TestClient, body: dict) -> None:
    assert client.post("/api/cart/quote", json=body).status_code == 501


@pytest.mark.parametrize(
    ("path", "params"),
    [
        ("/orders", {"from": "2026-12-30", "to": "2026-12-29"}),
        ("/orders", {"from": "today"}),
        ("/reports/sales", {}),
        ("/reports/sales", {"from": "2026-12-30", "to": "2026-12-29"}),
        ("/reports/sales", {"from": "2026-01-01", "to": "2027-01-02"}),
    ],
)
def test_bad_date_ranges_are_refused(client: TestClient, path: str, params: dict) -> None:
    assert client.get("/api" + path, params=params).status_code == 422


def test_required_headers(client: TestClient) -> None:
    refund = REFUND_LINES | {"reason": "Wrong item", "expected_cents": 160}

    assert client.post("/api/orders", json=CART).status_code == 422
    assert client.post("/api/orders/a/refunds", json=refund).status_code == 422
    assert client.get("/api/public/invoice").status_code == 422
    assert client.post("/api/webhooks/stripe", content=b"{}").status_code == 422


@pytest.mark.parametrize(
    "email", ["", "a", "a@b", "a b@example.test", "a@example.test\nBcc: x@y.z"]
)
def test_bad_email_addresses_are_refused(client: TestClient, email: str) -> None:
    response = client.post("/api/public/invoice/email", json={"email": email}, headers=TOKEN)

    assert response.status_code == 422
