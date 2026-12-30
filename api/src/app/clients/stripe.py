from dataclasses import dataclass
from typing import Any

from app.clients import http
from app.config import Settings
from app.domain.stripe import CURRENCY, PaymentAttempt, PaymentIntent, StripeAccount

V2_VERSION = "2026-12-16.endive"


class StripeError(Exception):
    """A Stripe call failed. The message is logged, so it never holds a key or Stripe's own text."""


class StripeNoAnswer(StripeError):
    """Stripe gave no clear answer, so the request may still have worked."""


class StripeRefused(StripeError):
    """Stripe refused the request, so it changed nothing."""

    def __init__(self, message: str, *, status: int, code: str | None) -> None:
        super().__init__(message)
        self.code = code
        self.no_access = status in (401, 403)
        # The shop may have removed this app, but Stripe can answer a bad platform key the same way.
        self.account_refused = status == 403 and code == "account_invalid"


@dataclass(frozen=True)
class Stripe:
    settings: Settings

    async def create_account(self) -> StripeAccount:
        body = {
            "dashboard": "full",
            "identity": {"country": "SG"},
            "configuration": {
                "merchant": {"capabilities": {"paynow_payments": {"requested": True}}}
            },
            "defaults": {
                "responsibilities": {"fees_collector": "stripe", "losses_collector": "stripe"}
            },
        }
        created = await self._call("POST", "accounts", json=body)
        if not isinstance(account_id := created.get("id"), str):
            raise StripeNoAnswer("Stripe's new account has no ID")
        return StripeAccount.new(account_id)

    async def get_account(self, account_id: str) -> StripeAccount:
        return _read(StripeAccount, await self._call("GET", f"accounts/{account_id}"))

    async def create_onboarding_url(self, account_id: str, *, return_url: str) -> str:
        body = {
            "account": account_id,
            "use_case": {
                "type": "account_onboarding",
                "account_onboarding": {"return_url": return_url, "refresh_url": return_url},
            },
        }
        link = await self._call("POST", "account_links", json=body)
        if not isinstance(url := link.get("url"), str):
            raise StripeNoAnswer("Stripe's account link has no address")
        return url

    async def create_payment(self, attempt: PaymentAttempt) -> PaymentIntent:
        """Create and confirm the attempt's payment. A repeat returns the first one's answer."""
        form = {
            "amount": str(attempt.amount_cents),
            "currency": CURRENCY,
            "confirm": "true",
            "automatic_payment_methods[enabled]": "true",
            "automatic_payment_methods[allow_redirects]": "never",
            "payment_method_data[type]": "paynow",
            "metadata[attempt_id]": attempt.id,
            "metadata[order_id]": attempt.order_id,
        }
        body = await self._call(
            "POST",
            "payment_intents",
            form=form,
            account_id=attempt.stripe_account_id,
            idempotency_key=attempt.id,
        )
        return _read(PaymentIntent, body)

    async def get_payment(self, account_id: str, payment_intent_id: str) -> PaymentIntent:
        path = f"payment_intents/{payment_intent_id}"
        return _read(PaymentIntent, await self._call("GET", path, account_id=account_id))

    async def cancel_payment(self, account_id: str, payment_intent_id: str) -> PaymentIntent:
        path = f"payment_intents/{payment_intent_id}/cancel"
        return _read(PaymentIntent, await self._call("POST", path, account_id=account_id))

    async def _call(
        self,
        method: str,
        path: str,
        *,
        form: dict[str, str] | None = None,
        json: dict[str, Any] | None = None,
        account_id: str | None = None,
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        """Call Stripe's v1 API, or its v2 API when the body is `json`."""
        if not self.settings.stripe_secret_key:
            raise StripeNoAnswer("STRIPE_SECRET_KEY is missing")
        headers = {"Authorization": f"Bearer {self.settings.stripe_secret_key.get_secret_value()}"}
        if account_id:
            headers["Stripe-Account"] = account_id
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key
        if json is not None:
            headers["Stripe-Version"] = V2_VERSION
        namespace = "v1" if json is None else "v2/core"
        action = f"{method} {path.split('/')[0]}"
        try:
            response = await http.send(
                method,
                f"{self.settings.stripe_api_url}/{namespace}/{path}",
                headers=headers,
                data=form,
                json=json,
            )
        except http.ConnectionFailed as error:
            raise StripeNoAnswer(f"{action} did not complete: {error}") from None
        try:
            body = response.json()
        except ValueError:
            body = None
        if not isinstance(body, dict):
            raise StripeNoAnswer(f"{action} returned {response.status_code} without an object")
        if response.status_code == 200:
            return body
        request_id = response.headers.get("Request-Id")
        raise _failure(action, response.status_code, body.get("error"), request_id)


def _failure(action: str, status: int, error: Any, request_id: str | None) -> StripeError:
    details = error if isinstance(error, dict) else {}
    code = details.get("code")
    message = f"{action} returned {status} {code or details.get('type') or ''}".rstrip()
    if request_id:
        message += f" ({request_id})"
    # A reused key means that an earlier request with it did reach Stripe.
    if status in (400, 401, 402, 403, 404) and details.get("type") != "idempotency_error":
        return StripeRefused(message, status=status, code=code)
    return StripeNoAnswer(message)


def _read[T: (StripeAccount, PaymentIntent)](shape: type[T], body: dict[str, Any]) -> T:
    try:
        return shape.read(body)
    except AttributeError, KeyError, TypeError:
        raise StripeNoAnswer(f"Stripe's {shape.__name__} could not be read") from None
