from dataclasses import replace
from typing import Any

import pytest
from fake_stripe import WEBHOOK_SECRET, sign

from app.domain.stripe import (
    PaymentAttempt,
    PaymentIntent,
    StripeAccount,
    is_signed,
    mismatch,
)

NOW = 1_800_000_000
BODY = b'{"id": "evt_1"}'
ATTEMPT = PaymentAttempt(
    id="attempt",
    order_id="order",
    owner_id="owner",
    stripe_account_id="acct_fake",
    payment_intent_id="pi_1",
    amount_cents=1000,
    status="open",
    created_at="2026-01-01T00:00:00Z",
)
INTENT = PaymentIntent(
    id="pi_1",
    status="succeeded",
    amount_cents=1000,
    received_cents=1000,
    currency="sgd",
    livemode=False,
    attempt_id="attempt",
    order_id="order",
    qr_data=None,
)


def account(**values: Any) -> StripeAccount:
    ready = {
        "id": "acct_fake",
        "charges_enabled": True,
        "details_submitted": True,
        "requirements": {"currently_due": [], "past_due": []},
        "capabilities": {"paynow_payments": "active"},
    }
    return StripeAccount.read(ready | values)


@pytest.mark.parametrize(
    ("values", "status"),
    [
        ({}, "ready"),
        ({"requirements": {"currently_due": ["person.dob"]}}, "ready"),
        ({"charges_enabled": False}, "under_review"),
        ({"capabilities": {"paynow_payments": "pending"}}, "under_review"),
        ({"capabilities": {}}, "under_review"),
        ({"charges_enabled": False, "details_submitted": False}, "incomplete"),
        ({"charges_enabled": False, "requirements": {"currently_due": ["x"]}}, "incomplete"),
        ({"charges_enabled": False, "requirements": {"past_due": ["x"]}}, "incomplete"),
        ({"charges_enabled": False, "requirements": None, "capabilities": None}, "under_review"),
    ],
)
def test_the_account_status(values: dict[str, Any], status: str) -> None:
    assert account(**values).status == status


@pytest.mark.parametrize("age", [-300, 0, 300])
def test_a_signature_is_accepted_within_five_minutes(age: int) -> None:
    assert is_signed(BODY, sign(BODY, at=NOW - age), WEBHOOK_SECRET, NOW)


@pytest.mark.parametrize("age", [-301, 301])
def test_an_old_or_future_signature_is_refused(age: int) -> None:
    assert not is_signed(BODY, sign(BODY, at=NOW - age), WEBHOOK_SECRET, NOW)


def test_any_v1_signature_may_match() -> None:
    timestamp, valid, _ = sign(BODY, at=NOW).split(",")

    assert is_signed(BODY, f"{timestamp},v1=other,{valid}", WEBHOOK_SECRET, NOW)
    assert not is_signed(BODY, f"{timestamp},{valid.replace('v1', 'v0')}", WEBHOOK_SECRET, NOW)


@pytest.mark.parametrize(
    "header",
    ["", "t=", "v1=abc", f"t={NOW}", f"t={NOW},v1=", f"t={NOW},v1=\u00e9", "t=\u0661,v1=a"]
    + ["t=-1,v1=a", f"t={'9' * 5000},v1=a", "nonsense"],
)
def test_a_malformed_signature_is_refused(header: str) -> None:
    assert not is_signed(BODY, header, WEBHOOK_SECRET, NOW)


def test_a_changed_body_or_secret_is_refused() -> None:
    header = sign(BODY, at=NOW)

    assert not is_signed(BODY + b" ", header, WEBHOOK_SECRET, NOW)
    assert not is_signed(BODY, header, "whsec_other", NOW)


@pytest.mark.parametrize(
    ("changes", "problem"),
    [
        ({}, None),
        ({"livemode": True}, "mode"),
        ({"attempt_id": "other"}, "attempt"),
        ({"order_id": "other"}, "order"),
        ({"id": "pi_2"}, "PaymentIntent ID"),
        ({"currency": "usd"}, "currency"),
        ({"amount_cents": 999}, "amount"),
        ({"received_cents": 999}, "amount"),
        ({"status": "requires_action", "received_cents": 0}, None),
    ],
)
def test_a_payment_must_match_its_attempt(changes: dict[str, Any], problem: str | None) -> None:
    assert mismatch(ATTEMPT, replace(INTENT, **changes), "acct_fake") == problem


def test_a_payment_must_come_from_the_attempts_account() -> None:
    assert mismatch(ATTEMPT, INTENT, "acct_other") == "account"
    assert mismatch(ATTEMPT, INTENT, None) == "account"
    assert mismatch(replace(ATTEMPT, payment_intent_id=None), INTENT, "acct_fake") is None
