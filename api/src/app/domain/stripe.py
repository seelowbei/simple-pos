import hashlib
import hmac
from dataclasses import dataclass
from typing import Any, Literal

type StripeStatus = Literal["not_connected", "incomplete", "under_review", "ready"]

MIN_STRIPE_CENTS = 50
CURRENCY = "sgd"
SIGNATURE_TOLERANCE_SECONDS = 300


@dataclass(frozen=True, slots=True)
class StripeLink:
    """A shop's saved Stripe account. The ID is kept after a disconnect, for reconnecting."""

    account_id: str | None
    linked: bool
    status: StripeStatus


@dataclass(frozen=True, slots=True)
class StripeAccount:
    id: str
    charges_enabled: bool
    details_submitted: bool
    needs_information: bool
    paynow_active: bool

    @classmethod
    def new(cls, account_id: str) -> StripeAccount:
        return cls(
            id=account_id,
            charges_enabled=False,
            details_submitted=False,
            needs_information=True,
            paynow_active=False,
        )

    @classmethod
    def read(cls, body: dict[str, Any]) -> StripeAccount:
        requirements = body.get("requirements") or {}
        return cls(
            id=body["id"],
            charges_enabled=body["charges_enabled"] is True,
            details_submitted=body["details_submitted"] is True,
            needs_information=bool(
                requirements.get("currently_due") or requirements.get("past_due")
            ),
            paynow_active=(body.get("capabilities") or {}).get("paynow_payments") == "active",
        )

    @property
    def status(self) -> StripeStatus:
        if self.charges_enabled and self.paynow_active:
            return "ready"
        if not self.details_submitted or self.needs_information:
            return "incomplete"
        return "under_review"


@dataclass(frozen=True, slots=True)
class PaymentAttempt:
    id: str
    order_id: str
    owner_id: str
    stripe_account_id: str
    payment_intent_id: str | None
    amount_cents: int
    status: Literal["creating", "open", "failed", "cancelled", "succeeded"]
    created_at: str


@dataclass(frozen=True, slots=True)
class PaymentIntent:
    id: str
    status: str
    amount_cents: int
    received_cents: int
    currency: str
    livemode: bool
    attempt_id: str | None
    order_id: str | None
    qr_data: str | None

    @classmethod
    def read(cls, body: dict[str, Any]) -> PaymentIntent:
        metadata = body.get("metadata") or {}
        qr = (body.get("next_action") or {}).get("paynow_display_qr_code") or {}
        return cls(
            id=body["id"],
            status=body["status"],
            amount_cents=body["amount"],
            received_cents=body.get("amount_received") or 0,
            currency=body["currency"],
            livemode=body["livemode"],
            attempt_id=metadata.get("attempt_id"),
            order_id=metadata.get("order_id"),
            qr_data=qr.get("data"),
        )


def mismatch(attempt: PaymentAttempt, intent: PaymentIntent, account_id: str | None) -> str | None:
    """Name the first detail of Stripe's payment that is not the one this attempt asked for."""
    checks = {
        "mode": intent.livemode is False,
        "account": account_id == attempt.stripe_account_id,
        "attempt": intent.attempt_id == attempt.id,
        "order": intent.order_id == attempt.order_id,
        "PaymentIntent ID": attempt.payment_intent_id in (None, intent.id),
        "currency": intent.currency == CURRENCY,
        "amount": intent.amount_cents == attempt.amount_cents
        and (intent.status != "succeeded" or intent.received_cents == attempt.amount_cents),
    }
    return next((name for name, matches in checks.items() if not matches), None)


def is_signed(body: bytes, header: str, secret: str, now: float) -> bool:
    """Check a `Stripe-Signature` header against the exact bytes that were received."""
    parts = [part.strip().partition("=")[::2] for part in header.split(",")]
    timestamp = next((value for name, value in parts if name == "t"), "")
    if not (timestamp.isascii() and timestamp.isdigit() and len(timestamp) <= 12):
        return False
    if abs(now - int(timestamp)) > SIGNATURE_TOLERANCE_SECONDS:
        return False
    signed = timestamp.encode() + b"." + body
    expected = hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest().encode()
    signatures = [value.encode() for name, value in parts if name == "v1"]
    return any([hmac.compare_digest(expected, signature) for signature in signatures])
