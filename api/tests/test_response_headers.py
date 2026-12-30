import re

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


def test_the_docs_policy_allows_what_the_page_loads(client: TestClient) -> None:
    page = client.get("/api/docs")
    policy = dict(
        rule.split(" ", 1) for rule in page.headers["content-security-policy"].split("; ")
    )

    scripts = re.findall(r'<script src="([^"]+)"', page.text)
    styles = re.findall(r'rel="stylesheet" href="([^"]+)"', page.text)
    icons = re.findall(r'rel="shortcut icon" href="([^"]+)"', page.text)
    assert scripts and styles and icons
    for rule, urls in {"script-src": scripts, "style-src": styles, "img-src": icons}.items():
        assert all(url.startswith(policy[rule].split(" ")[0]) for url in urls), rule
    assert policy["default-src"] == "'none'"
