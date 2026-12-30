from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.error_handlers import body_too_large
from app.response_headers import API_HEADERS


def test_every_kind_of_response_has_the_security_headers(app: FastAPI, client: TestClient) -> None:
    @app.get("/api/test/crash")
    async def crash() -> None:
        raise RuntimeError

    responses = {
        200: client.get("/api/health"),
        401: client.get("/api/me"),
        404: client.get("/api/nothing"),
        422: client.get("/api/public/invoice"),
        500: client.get("/api/test/crash"),
        413: body_too_large(),
    }

    for status, response in responses.items():
        assert response.status_code == status
        assert (
            API_HEADERS.items()
            <= {name: response.headers.get(name) for name in API_HEADERS}.items()
        ), status


def test_a_route_keeps_the_headers_it_sets(client: TestClient) -> None:
    response = client.get("/api/auth/google/login", follow_redirects=False)

    assert response.headers.get_list("referrer-policy") == ["no-referrer"]
    assert response.headers.get_list("cache-control") == ["no-store"]
    assert response.headers["x-content-type-options"] == "nosniff"
