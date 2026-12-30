import json
import logging
import time
from typing import Any

from app.clients.stripe import Stripe
from app.db import owners, payment_attempts
from app.db.database import Database
from app.domain.errors import ErrorCode
from app.domain.stripe import PaymentIntent, is_signed, mismatch
from app.errors import AppError
from app.services import payments, stripe_account

logger = logging.getLogger(__name__)


async def receive(db: Database, stripe: Stripe, body: bytes, signature: str) -> None:
    """Check and handle one webhook event. An error makes Stripe send it again later."""
    secret = stripe.settings.stripe_webhook_secret
    if not secret:
        logger.error("Stripe event refused: STRIPE_WEBHOOK_SECRET is not set")
        raise AppError(ErrorCode.INTERNAL_ERROR, "Stripe events cannot be checked right now.")
    if not is_signed(body, signature, secret.get_secret_value(), time.time()):
        raise AppError(ErrorCode.VALIDATION, "The Stripe signature is not valid.")
    event = json.loads(body)
    if event.get("livemode") is not False:
        return

    account_id = event.get("account")
    match event.get("type"):
        case "payment_intent.succeeded" | "payment_intent.payment_failed":
            await _payment_changed(db, account_id, event["data"]["object"])
        case "account.updated" if account_id:
            if await owners.is_stripe_linked(db, account_id):
                await stripe_account.refresh(db, stripe, account_id)
        case "account.application.deauthorized" if account_id:
            await db.batch([owners.forget_stripe(account_id)])


async def _payment_changed(db: Database, account_id: str | None, body: dict[str, Any]) -> None:
    intent = PaymentIntent.read(body)
    attempt = await payment_attempts.find(db, intent.attempt_id) if intent.attempt_id else None
    if attempt is None:
        return
    if problem := mismatch(attempt, intent, account_id):
        logger.error("Stripe event does not match attempt %s: %s", attempt.id, problem)
    elif intent.status == "succeeded":
        await payments.settle(db, attempt, intent)
    else:
        await db.batch([payment_attempts.set_failed(attempt.id, intent.id)])
