"""Stands in for Stripe's API. Tests replace `http.send` with `FakeStripe.send`."""

import hashlib
import hmac
import json
import time
from collections.abc import Callable
from typing import Any

import httpx2

from app.clients import http
from app.config import Settings

SECRET_KEY = "sk_test_fake"
WEBHOOK_SECRET = "whsec_fake"
ACCOUNT = "acct_fake"
READY = {"stripe_account_id": ACCOUNT, "stripe_linked": 1, "stripe_status": "ready"}


def stripe_settings(**values: Any) -> Settings:
    defaults = {
        "environment": "local",
        "app_origin": "http://localhost:5173",
        "stripe_secret_key": SECRET_KEY,
        "stripe_webhook_secret": WEBHOOK_SECRET,
    }
    return Settings(**defaults | values)


def sign(body: bytes, *, secret: str = WEBHOOK_SECRET, at: float | None = None) -> str:
    timestamp = str(int(time.time() if at is None else at))
    digest = hmac.new(secret.encode(), timestamp.encode() + b"." + body, hashlib.sha256)
    return f"t={timestamp},v1={digest.hexdigest()},v0=ignored"


def event(kind: str, data: dict[str, Any], **values: Any) -> bytes:
    body = {"type": kind, "livemode": False, "account": ACCOUNT, "data": {"object": data}}
    return json.dumps(body | values).encode()


def reply(status: int, body: Any) -> httpx2.Response:
    return httpx2.Response(status, json=body)


def refusal(status: int, code: str, kind: str = "invalid_request_error") -> httpx2.Response:
    error = {"code": code, "type": kind, "message": "private detail"}
    return reply(status, {"error": error})


class FakeStripe:
    """Keeps payments and accounts, and repeats an answer for a repeated idempotency key.

    `answers` replaces the answer of a call, by its name in `calls`. `before` runs just before the
    call reaches Stripe, and `lost` does the work but drops the answer. `revoked` holds accounts
    that no longer give this app access.
    """

    def __init__(self) -> None:
        self.calls: list[str] = []
        self.requests: list[tuple[dict[str, str], dict[str, Any]]] = []
        self.payments: dict[str, dict[str, Any]] = {}
        self.accounts: dict[str, dict[str, Any]] = {}
        self.keys: dict[str, str] = {}
        self.answers: dict[str, httpx2.Response | Exception] = {}
        self.before: dict[str, Callable[[], None]] = {}
        self.lost: set[str] = set()
        self.revoked: set[str] = set()

    def add_account(self, account_id: str = ACCOUNT, **values: Any) -> dict[str, Any]:
        self.accounts[account_id] = {
            "id": account_id,
            "charges_enabled": True,
            "details_submitted": True,
            "requirements": {"currently_due": [], "past_due": []},
            "capabilities": {"paynow_payments": "active"},
        } | values
        return self.accounts[account_id]

    def add_payment(self, attempt_id: str = "attempt", **values: Any) -> dict[str, Any]:
        payment_id = f"pi_{len(self.payments) + 1}"
        payment = {
            "id": payment_id,
            "status": "requires_action",
            "amount": 1000,
            "amount_received": 0,
            "currency": "sgd",
            "livemode": False,
            "metadata": {"attempt_id": attempt_id, "order_id": "order"},
            "next_action": {"paynow_display_qr_code": {"data": f"https://qr.test/{payment_id}"}},
        } | values
        self.payments[payment["id"]] = payment
        return payment

    def succeed(self, payment: dict[str, Any]) -> dict[str, Any]:
        payment.update(status="succeeded", amount_received=payment["amount"], next_action=None)
        return payment

    async def send(
        self,
        method: str,
        url: str,
        *,
        headers: dict[str, str],
        data: dict[str, str] | None,
        json: dict[str, Any] | None,
    ) -> httpx2.Response:
        base = "https://api.stripe.com/" + ("v1/" if json is None else "v2/core/")
        assert url.startswith(base)
        assert ("Stripe-Version" in headers) == (json is not None)
        assert headers["Authorization"] == f"Bearer {SECRET_KEY}"
        parts = url.removeprefix(base).split("/")
        name = " ".join([method, parts[0], *parts[2:]])
        self.calls.append(name)
        body = data or json or {}
        self.requests.append((headers, body))
        # Stripe refuses new platforms that create accounts through v1.
        assert json is not None or name not in ("POST accounts", "POST account_links")
        if hook := self.before.pop(name, None):
            hook()
        answer = self.answers.get(name)
        if isinstance(answer, Exception):
            raise answer
        if answer is not None:
            return answer
        if headers.get("Stripe-Account") in self.revoked:
            return refusal(403, "account_invalid")
        response = self._answer(name, parts, headers, body)
        if name in self.lost:
            self.lost.remove(name)
            raise http.ConnectionFailed("ReadTimeout")
        return response

    def _answer(
        self, name: str, parts: list[str], headers: dict[str, str], data: dict[str, Any]
    ) -> httpx2.Response:
        match name:
            case "POST accounts":
                account_id = f"acct_new{len(self.accounts) + 1}"
                new = {"charges_enabled": False, "details_submitted": False, "capabilities": {}}
                self.add_account(account_id, **new)
                return reply(200, {"id": account_id, "object": "v2.core.account"})
            case "GET accounts":
                found = self.accounts.get(parts[1])
                return reply(200, found) if found else refusal(403, "account_invalid")
            case "POST account_links":
                return reply(200, {"url": f"https://connect.stripe.test/{data['account']}"})
            case "POST payment_intents":
                key = headers["Idempotency-Key"]
                if key not in self.keys:
                    metadata = {
                        "attempt_id": data["metadata[attempt_id]"],
                        "order_id": data["metadata[order_id]"],
                    }
                    payment = self.add_payment(
                        amount=int(data["amount"]), currency=data["currency"], metadata=metadata
                    )
                    self.keys[key] = payment["id"]
                return reply(200, self.payments[self.keys[key]])
            case "GET payment_intents":
                return reply(200, self.payments[parts[1]])
            case "POST payment_intents cancel":
                payment = self.payments[parts[1]]
                if payment["status"] in ("succeeded", "canceled"):
                    return refusal(400, "payment_intent_unexpected_state")
                payment.update(status="canceled", next_action=None)
                return reply(200, payment)
        raise AssertionError(f"Unexpected Stripe call: {name}")
