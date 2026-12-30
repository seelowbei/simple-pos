import asyncio
import base64
import hashlib
import hmac
import json
import time
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import httpx2
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from test_config import SECRETS, make_env

from app import hosting_test
from app.config import Settings
from app.dependencies import get_settings

KEY = {"X-Hosting-Test-Key": SECRETS["HOSTING_TEST_KEY"]}
JPEG = b"\xff\xd8\xff" + bytes(100 * 1024 - 3)
KEYED = [
    ("POST", "/d1"),
    ("POST", "/kv"),
    ("POST", "/stripe"),
    ("GET", "/stripe/pi_1"),
    ("POST", "/email"),
    ("GET", "/cron"),
]


class FakeKV:
    def __init__(self) -> None:
        self.values: dict = {}

    async def put(self, key: str, value: object, options: dict) -> None:
        self.values[key] = value

    async def get(self, key: str, kind: str = "text") -> object:
        return self.values.get(key)

    async def delete(self, key: str) -> None:
        self.values.pop(key, None)


@pytest.fixture
def kv() -> FakeKV:
    return FakeKV()


def make_client(app: FastAPI, kv: FakeKV, environment: str, **values: str) -> TestClient:
    settings = Settings.from_env(make_env(environment, **values))

    async def test_settings() -> Settings:
        return settings

    app.dependency_overrides[get_settings] = test_settings

    async def with_env(scope, receive, send):
        await app({**scope, "env": SimpleNamespace(IMAGES=kv)}, receive, send)

    return TestClient(with_env, base_url="https://example.test", raise_server_exceptions=False)


@pytest.fixture
def staging(app: FastAPI, kv: FakeKV) -> TestClient:
    return make_client(app, kv, "staging", **SECRETS)


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch) -> SimpleNamespace:
    fake = SimpleNamespace(calls=[], status=[200], body=[{}])

    async def send(method: str, url: str, **options: object) -> httpx2.Response:
        fake.calls.append(SimpleNamespace(method=method, url=url, **options))
        return httpx2.Response(fake.status[0], json=fake.body[0])

    monkeypatch.setattr(hosting_test.http, "send", send)
    return fake


@pytest.mark.parametrize(("method", "path"), KEYED)
@pytest.mark.parametrize("headers", [{}, {"X-Hosting-Test-Key": "wrong"}])
def test_the_key_is_required(
    staging: TestClient, sent, method: str, path: str, headers: dict
) -> None:
    response = staging.request(method, f"/api/hosting-test{path}", headers=headers)

    assert response.status_code == 404
    assert sent.calls == []


@pytest.mark.parametrize("path", ["", "/google", "/cron"])
@pytest.mark.parametrize(
    ("environment", "values"),
    [("production", SECRETS), ("staging", {**SECRETS, "HOSTING_TEST_KEY": ""})],
)
def test_the_routes_are_off_in_production_and_without_a_key(
    app: FastAPI, kv: FakeKV, environment: str, values: dict, path: str
) -> None:
    client = make_client(app, kv, environment, **values)

    assert client.get(f"/api/hosting-test{path}", headers=KEY).status_code == 404
    signature = {"Stripe-Signature": "t=1,v1=a"}
    assert client.post("/api/webhooks/stripe", headers=signature).status_code == 501
    assert client.get("/api/auth/google/callback").status_code == 501


def test_cron_is_recorded_only_when_the_test_is_on(kv: FakeKV) -> None:
    off = make_env("production", **SECRETS)
    off.IMAGES = kv
    asyncio.run(hosting_test.run_cron(off))
    assert kv.values == {}

    on = make_env("staging", **SECRETS)
    on.IMAGES = kv
    asyncio.run(hosting_test.run_cron(on))
    assert "hosting-test/cron" in kv.values


def test_d1_and_kv(staging: TestClient, kv: FakeKV) -> None:
    assert staging.post("/api/hosting-test/d1", headers=KEY).json()["passed"]
    assert staging.post("/api/hosting-test/kv", headers=KEY, content=JPEG).json()["passed"]
    assert kv.values == {}

    for bad in (b"not a jpeg", JPEG + b"x"):
        assert staging.post("/api/hosting-test/kv", headers=KEY, content=bad).status_code == 422


def test_stripe_uses_the_connected_account(staging: TestClient, sent) -> None:
    qr = {"data": "qr", "image_url_svg": "https://example.test/qr.svg"}
    sent.body[0] = {
        "id": "pi_1",
        "livemode": False,
        "status": "requires_action",
        "next_action": {"paynow_display_qr_code": qr},
    }

    result = staging.post("/api/hosting-test/stripe", headers=KEY).json()

    assert result["passed"] and result["id"] == "pi_1"
    assert sent.calls[0].headers["Stripe-Account"] == SECRETS["DEMO_STRIPE_ACCOUNT_ID"]
    assert sent.calls[0].data["metadata[hosting_test]"] == "staging"


def test_a_stripe_permission_error_hides_the_message(staging: TestClient, sent) -> None:
    sent.status[0] = 403
    sent.body[0] = {"error": {"code": "more_permissions_required", "message": "key rk_test_x"}}

    response = staging.post("/api/hosting-test/stripe", headers=KEY)

    assert response.status_code == 502
    assert "more_permissions_required" in response.text and "rk_test" not in response.text


def test_email_goes_only_to_an_allowed_address(
    app: FastAPI, kv: FakeKV, staging: TestClient, sent
) -> None:
    sent.body[0] = {"Messages": [{"Status": "success"}]}

    assert staging.post("/api/hosting-test/email", headers=KEY).json()["passed"]
    assert sent.calls[0].json["Messages"][0]["To"] == [{"Email": "one@example.test"}]

    local = make_client(app, kv, "local", **SECRETS)
    assert local.post("/api/hosting-test/email", headers=KEY).status_code == 422
    assert len(sent.calls) == 1


def test_google_login(staging: TestClient, sent) -> None:
    started = staging.get("/api/hosting-test/google", follow_redirects=False)
    query = {k: v[0] for k, v in parse_qs(urlsplit(started.headers["location"]).query).items()}
    claims = {
        "iss": "https://accounts.google.com",
        "aud": SECRETS["GOOGLE_CLIENT_ID"],
        "exp": time.time() + 60,
        "nonce": query["nonce"],
        "sub": "1",
        "email": "private@example.test",
        "email_verified": True,
    }
    payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).rstrip(b"=").decode()
    sent.body[0] = {"id_token": f"a.{payload}.c"}

    wrong = staging.get("/api/auth/google/callback", params={"code": "c", "state": "other"})
    assert wrong.status_code == 422 and sent.calls == []

    done = staging.get("/api/auth/google/callback", params={"code": "c", "state": query["state"]})
    assert "passed" in done.text and "private@example.test" not in done.text
    verifier = sent.calls[0].data["code_verifier"]
    challenge = hosting_test.base64url(hashlib.sha256(verifier.encode()).digest())
    assert challenge == query["code_challenge"]


def sign(body: bytes, timestamp: int) -> str:
    secret = SECRETS["STRIPE_WEBHOOK_SECRET"].encode()
    digest = hmac.new(secret, f"{timestamp}.".encode() + body, hashlib.sha256).hexdigest()
    return f"t={timestamp},v1=bad,v1={digest}"


def event(environment: str) -> bytes:
    intent = {"id": "pi_1", "metadata": {"hosting_test": environment}}
    return json.dumps(
        {"type": "payment_intent.succeeded", "livemode": False, "data": {"object": intent}}
    ).encode()


@pytest.mark.parametrize(("environment", "saved"), [("staging", True), ("local", False)])
def test_webhook_keeps_only_its_own_payments(
    staging: TestClient, kv: FakeKV, environment: str, saved: bool
) -> None:
    body = event(environment)
    headers = {"Stripe-Signature": sign(body, int(time.time()))}

    response = staging.post("/api/webhooks/stripe", content=body, headers=headers)

    assert response.json() == {"received": True}
    assert ("hosting-test/webhook/pi_1" in kv.values) == saved


@pytest.mark.parametrize("age", [0, 301])
def test_webhook_refuses_a_changed_body_or_an_old_signature(
    staging: TestClient, kv: FakeKV, age: int
) -> None:
    body = event("staging")
    headers = {"Stripe-Signature": sign(body, int(time.time()) - age)}
    content = body if age else body + b" "

    response = staging.post("/api/webhooks/stripe", content=content, headers=headers)

    assert response.status_code == 422
    assert kv.values == {}
