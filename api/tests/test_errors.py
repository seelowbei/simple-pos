import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.domain.errors import ErrorCode
from app.errors import AppError


class Body(BaseModel):
    qty: int


@pytest.fixture(autouse=True)
def failing_routes(app: FastAPI) -> None:
    @app.get("/api/test/app-error")
    async def raise_app_error() -> None:
        raise AppError(ErrorCode.ORDER_NOT_PENDING, "This order is already paid.")

    @app.get("/api/test/crash")
    async def crash() -> None:
        raise RuntimeError("secret detail")

    @app.post("/api/test/body")
    async def read_body(body: Body) -> None:
        return None


def test_app_errors_use_the_standard_shape(client: TestClient) -> None:
    response = client.get("/api/test/app-error")

    assert response.status_code == 409
    assert response.json() == {
        "error": {"code": "ORDER_NOT_PENDING", "message": "This order is already paid."}
    }


def test_validation_errors_name_the_field(client: TestClient) -> None:
    response = client.post("/api/test/body", json={"qty": "many"})

    assert response.status_code == 422
    error = response.json()["error"]
    assert error["code"] == "VALIDATION"
    assert error["message"].startswith("qty: ")


@pytest.mark.parametrize(
    ("method", "path", "content", "message"),
    [
        ("POST", "/items", "not json", "The request is not valid JSON."),
        (
            "POST",
            "/promos",
            '{"type": "percent", "value": 101}',
            "A percentage cannot be over 100.",
        ),
        (
            "GET",
            "/reports/sales?from=2026-02-02&to=2026-02-01",
            None,
            "The last day is before the first day.",
        ),
    ],
)
def test_validation_messages_are_readable(
    signed_in: TestClient, method: str, path: str, content: str | None, message: str
) -> None:
    response = signed_in.request(
        method, "/api" + path, content=content, headers={"Content-Type": "application/json"}
    )

    assert response.status_code == 422
    assert response.json() == {"error": {"code": "VALIDATION", "message": message}}


def test_unknown_paths_and_methods(client: TestClient) -> None:
    missing = client.get("/api/nothing")
    wrong_method = client.post("/api/health")

    assert (missing.status_code, missing.json()["error"]["code"]) == (404, "NOT_FOUND")
    assert wrong_method.status_code == 405
    assert wrong_method.json()["error"]["code"] == "METHOD_NOT_ALLOWED"
    assert "GET" in wrong_method.headers["allow"]


def test_crashes_hide_the_detail(client: TestClient) -> None:
    response = client.get("/api/test/crash")

    assert response.status_code == 500
    assert response.json()["error"]["code"] == "INTERNAL_ERROR"
    assert "secret detail" not in response.text
