import logging
import secrets
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from uuid import uuid4

from app.clients.stripe import Stripe, StripeError, StripeRefused
from app.config import Settings
from app.db import order_status, owners, payment_attempts
from app.db.database import ConstraintError, Database
from app.domain.order import Order, PaymentMethod, StripeAttempt, format_order_no
from app.domain.owner import Owner
from app.domain.paynow_qr import qr_text
from app.domain.stripe import MIN_STRIPE_CENTS, PaymentAttempt, PaymentIntent, mismatch
from app.domain.times import utc_text
from app.errors import AppError, ErrorCode
from app.services.orders import get, not_unpaid, save
from app.services.paynow import get_details

INVOICE_TOKEN_BYTES = 20

logger = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class StripeQrCode:
    amount_cents: int
    qr_data: str
    expires_at: str


@dataclass(frozen=True, slots=True)
class SystemQrCode:
    """Moves real money. Show "Demo: do not pay" next to it in the demo shop."""

    amount_cents: int
    qr_data: str
    reference: str


class AccountRefused(AppError):
    """Stripe refuses this app the account of an attempt that is still live."""

    def __init__(self, attempt: PaymentAttempt) -> None:
        error = _uncertain()
        super().__init__(error.code, error.message)
        self.attempt = attempt


async def pay_cash(
    db: Database, stripe: Stripe, owner_id: str, order_id: str, received_cents: int
) -> Order:
    order = await get(db, owner_id, order_id)
    change_cents = received_cents - order.total_cents
    if order.status == "pending":
        if change_cents < 0:
            raise AppError(ErrorCode.CASH_TOO_LOW, "The cash received is less than the total.")
        await close_live_attempt(db, stripe, owner_id, order_id)
    return await mark_paid(
        db,
        owner_id,
        order_id,
        "cash",
        cash_received_cents=received_cents,
        change_cents=change_cents,
    )


async def pay_none(db: Database, owner_id: str, order_id: str) -> Order:
    order = await get(db, owner_id, order_id)
    if order.status == "pending" and order.total_cents > 0:
        raise AppError(ErrorCode.VALIDATION, "This order has an amount to pay.")
    return await mark_paid(db, owner_id, order_id, "none")


async def cancel_order(db: Database, stripe: Stripe, owner_id: str, order_id: str) -> Order:
    """Cancel an unpaid order and return its promo use. A repeat returns the cancelled order."""
    order = await get(db, owner_id, order_id)
    if order.status == "pending":
        await close_live_attempt(db, stripe, owner_id, order_id)
        writes = order_status.cancel(owner_id=owner_id, order_id=order_id)
        order = await save(db, owner_id, order_id, writes)
    if order.status != "cancelled":
        raise not_unpaid(order)
    return order


async def mark_paid(
    db: Database,
    owner_id: str,
    order_id: str,
    payment_method: PaymentMethod,
    *,
    cash_received_cents: int | None = None,
    change_cents: int | None = None,
    attempt_id: str | None = None,
    payment_intent_id: str | None = None,
) -> Order:
    """Pay an order by any method and create its one invoice.

    A repeat with the same method returns the saved order and invoice unchanged. For Stripe, pass
    the attempt being paid; any other live attempt refuses the payment.
    """
    writes = order_status.mark_paid(
        owner_id=owner_id,
        order_id=order_id,
        payment_method=payment_method,
        invoice_id=str(uuid4()),
        invoice_token=secrets.token_urlsafe(INVOICE_TOKEN_BYTES),
        paid_at=utc_text(datetime.now(UTC)),
        cash_received_cents=cash_received_cents,
        change_cents=change_cents,
        attempt_id=attempt_id,
        payment_intent_id=payment_intent_id,
    )
    order = await save(db, owner_id, order_id, writes)
    if order.status != "paid" or order.payment_method != payment_method:
        raise not_unpaid(order)
    return order


async def pay_paynow_auto(
    db: Database, stripe: Stripe, settings: Settings, owner: Owner, order_id: str
) -> StripeQrCode | SystemQrCode:
    """Close any earlier Stripe QR and make a new one, or show the shop's own QR without Stripe."""
    order = await get(db, owner.id, order_id)
    if order.status != "pending":
        raise not_unpaid(order)
    link = await owners.get_stripe_link(db, owner.id)
    if link.status != "ready" or order.total_cents < MIN_STRIPE_CENTS:
        return await _show_system_qr(db, stripe, settings, owner, order)
    await close_live_attempt(db, stripe, owner.id, order_id)
    attempt = await _start_attempt(db, owner.id, order_id)
    return await _make_stripe_qr(db, stripe, attempt)


async def pay_paynow_system(
    db: Database, stripe: Stripe, settings: Settings, owner: Owner, order_id: str
) -> SystemQrCode:
    order = await get(db, owner.id, order_id)
    if order.status != "pending":
        raise not_unpaid(order)
    return await _show_system_qr(db, stripe, settings, owner, order)


async def confirm_paynow(db: Database, owner_id: str, order_id: str) -> Order:
    """Mark the order paid because the cashier saw the transfer in the shop's bank app."""
    order = await get(db, owner_id, order_id)
    if order.status == "pending" and order.system_qr_shown_at is None:
        message = "The shop's own QR was not shown for this order."
        raise AppError(ErrorCode.PAYNOW_UNAVAILABLE, message)
    return await mark_paid(db, owner_id, order_id, "paynow_manual")


def paynow_unavailable() -> AppError:
    return AppError(ErrorCode.PAYNOW_UNAVAILABLE, "PayNow is not available for this order.")


async def check_payment(db: Database, stripe: Stripe, owner_id: str, order_id: str) -> Order:
    """Ask Stripe about the order's live attempt and save what it says."""
    order = await get(db, owner_id, order_id)
    attempt = await payment_attempts.find_live(db, owner_id=owner_id, order_id=order_id)
    if order.status != "pending" or attempt is None:
        return order
    try:
        if attempt.payment_intent_id is None:
            attempt = await _recover(db, stripe, attempt)
            if attempt is None:
                return await get(db, owner_id, order_id)
        intent = await _fetch(stripe, attempt)
    except StripeError as error:
        logger.warning("Payment check failed: %s", error)
        raise AppError(ErrorCode.STRIPE_ERROR, "Stripe did not answer. Check again.") from None
    if problem := mismatch(attempt, intent, attempt.stripe_account_id):
        _log_mismatch(attempt, problem)
        raise _uncertain()
    if intent.status == "succeeded":
        await settle(db, attempt, intent)
    elif intent.status == "canceled":
        await db.batch([payment_attempts.set_cancelled(attempt.id)])
    elif intent.status == "requires_payment_method":
        await db.batch([payment_attempts.set_failed(attempt.id, intent.id)])
    return await get(db, owner_id, order_id)


async def settle(db: Database, attempt: PaymentAttempt, intent: PaymentIntent) -> None:
    """Mark the order paid. The caller has checked that this is the attempt's successful payment.

    If the order was already cancelled or paid another way, this only records the late payment.
    """
    try:
        await mark_paid(
            db,
            attempt.owner_id,
            attempt.order_id,
            "paynow_stripe",
            attempt_id=attempt.id,
            payment_intent_id=intent.id,
        )
    except AppError as error:
        if error.code != ErrorCode.ORDER_NOT_PENDING:
            raise
        logger.warning("Stripe attempt %s was paid after its order was closed", attempt.id)


async def close_live_attempt(db: Database, stripe: Stripe, owner_id: str, order_id: str) -> None:
    """Make sure the order's Stripe QR can no longer be paid.

    If it was already paid, mark the order paid and stop the caller with ORDER_NOT_PENDING. If
    Stripe gives no clear answer, stop with PAYMENT_UNCERTAIN and change nothing. `AccountRefused`
    is the PAYMENT_UNCERTAIN for an account that Stripe refuses us.
    """
    attempt = await payment_attempts.find_live(db, owner_id=owner_id, order_id=order_id)
    if attempt is None:
        return
    try:
        if attempt.payment_intent_id is None:
            attempt = await _recover(db, stripe, attempt)
            if attempt is None:
                return
        intent = await _cancel_or_fetch(stripe, attempt)
    except StripeError as error:
        logger.warning("Closing Stripe attempt failed: %s", error)
        if isinstance(error, StripeRefused) and error.account_refused:
            raise AccountRefused(attempt) from None
        raise _uncertain() from None
    if intent.status == "canceled":
        await db.batch([payment_attempts.set_cancelled(attempt.id)])
        return
    if intent.status != "succeeded":
        raise _uncertain()
    if problem := mismatch(attempt, intent, attempt.stripe_account_id):
        _log_mismatch(attempt, problem)
        raise _uncertain()
    await settle(db, attempt, intent)
    raise not_unpaid(await get(db, owner_id, order_id))


async def _show_system_qr(
    db: Database, stripe: Stripe, settings: Settings, owner: Owner, order: Order
) -> SystemQrCode:
    details = await get_details(db, settings, owner)
    if details is None or order.total_cents == 0:
        raise paynow_unavailable()
    await close_live_attempt(db, stripe, owner.id, order.id)
    now = utc_text(datetime.now(UTC))
    shown = order_status.show_system_qr(owner_id=owner.id, order_id=order.id, shown_at=now)
    results = await db.batch([shown])
    if results[0].changes == 0:
        raise not_unpaid(await get(db, owner.id, order.id))
    reference = format_order_no(order.order_no)
    text = qr_text(details, amount_cents=order.total_cents, reference=reference)
    return SystemQrCode(order.total_cents, text, reference)


async def _start_attempt(db: Database, owner_id: str, order_id: str) -> PaymentAttempt:
    attempt_id = str(uuid4())
    start = payment_attempts.insert(
        attempt_id=attempt_id,
        owner_id=owner_id,
        order_id=order_id,
        created_at=utc_text(datetime.now(UTC)),
    )
    try:
        _, saved = await db.batch([start, payment_attempts.select(attempt_id)])
    except ConstraintError as error:
        if payment_attempts.is_already_live(error):
            message = "Another QR is being made for this order."
            raise AppError(ErrorCode.PAYMENT_LIVE, message) from error
        raise
    if saved.rows:
        return payment_attempts.to_attempt(saved.rows[0])
    order = await get(db, owner_id, order_id)
    raise paynow_unavailable() if order.status == "pending" else not_unpaid(order)


async def _make_stripe_qr(db: Database, stripe: Stripe, attempt: PaymentAttempt) -> StripeQrCode:
    failed = AppError(ErrorCode.STRIPE_ERROR, "Stripe could not make a QR. Try again.")
    try:
        intent = await stripe.create_payment(attempt)
    except StripeError as error:
        logger.warning("Making a Stripe QR failed: %s", error)
        if isinstance(error, StripeRefused):
            await db.batch([payment_attempts.set_cancelled(attempt.id)])
        raise failed from None

    _, saved = await db.batch(
        [payment_attempts.set_open(attempt.id, intent.id), payment_attempts.select(attempt.id)]
    )
    if saved.rows[0]["status"] != "open":
        order = await get(db, attempt.owner_id, attempt.order_id)
        raise failed if order.status == "pending" else not_unpaid(order)
    if problem := mismatch(attempt, intent, attempt.stripe_account_id):
        _log_mismatch(attempt, problem)
        raise failed
    if intent.status != "requires_action" or not intent.qr_data:
        logger.error("Stripe returned a payment without a QR, with status %s", intent.status)
        raise failed
    expires_at = StripeAttempt("open", attempt.created_at).expires_at
    return StripeQrCode(attempt.amount_cents, intent.qr_data, expires_at)


async def _recover(db: Database, stripe: Stripe, attempt: PaymentAttempt) -> PaymentAttempt | None:
    """Get the PaymentIntent ID that was never saved, or None if Stripe never made the payment."""
    try:
        intent = await stripe.create_payment(attempt)
    except StripeRefused as error:
        # Without access, Stripe says nothing about whether the first request worked.
        if error.no_access:
            raise
        await db.batch([payment_attempts.set_cancelled(attempt.id)])
        return None
    await db.batch([payment_attempts.set_open(attempt.id, intent.id)])
    return replace(attempt, payment_intent_id=intent.id)


async def _fetch(stripe: Stripe, attempt: PaymentAttempt) -> PaymentIntent:
    assert attempt.payment_intent_id is not None
    return await stripe.get_payment(attempt.stripe_account_id, attempt.payment_intent_id)


async def _cancel_or_fetch(stripe: Stripe, attempt: PaymentAttempt) -> PaymentIntent:
    assert attempt.payment_intent_id is not None
    try:
        return await stripe.cancel_payment(attempt.stripe_account_id, attempt.payment_intent_id)
    except StripeRefused:
        return await _fetch(stripe, attempt)


def _log_mismatch(attempt: PaymentAttempt, problem: str) -> None:
    logger.error("Stripe attempt %s does not match its payment: %s", attempt.id, problem)


def _uncertain() -> AppError:
    message = "Stripe has not confirmed what happened to this payment. Check it again."
    return AppError(ErrorCode.PAYMENT_UNCERTAIN, message)
