import logging
from datetime import UTC, datetime, timedelta

from app.clients.stripe import Stripe, StripeError
from app.db import order_status, orders, payment_attempts
from app.db.database import Database
from app.domain.errors import ErrorCode
from app.domain.order import StripeAttempt
from app.domain.stripe import PaymentAttempt
from app.domain.times import utc_text
from app.errors import AppError
from app.services import payments
from app.services.failures import describe_failure

UNPAID_LIFETIME = timedelta(hours=1)
ORDERS_PER_RUN = 10

logger = logging.getLogger(__name__)


async def cancel_old(db: Database, stripe: Stripe) -> None:
    """Cancel old unpaid orders of every shop. One that fails stays pending for a later run."""
    now = datetime.now(UTC)
    old = await orders.pick_unpaid(
        db, created_to=utc_text(now - UNPAID_LIFETIME), limit=ORDERS_PER_RUN
    )
    refused: list[PaymentAttempt] = []
    for owner_id, order_id in old:
        try:
            await payments.cancel_order(db, stripe, owner_id, order_id)
        except payments.AccountRefused as error:
            refused.append(error.attempt)
        except AppError as error:
            # ORDER_NOT_PENDING means that the order turned out to be paid.
            if error.code != ErrorCode.ORDER_NOT_PENDING:
                logger.warning("Old order %s is still unpaid: %s", order_id, error.code)
        except Exception as error:
            logger.error("Old order %s failed: %s", order_id, describe_failure(error))

    expired = [attempt for attempt in refused if _expires_at(attempt) <= utc_text(now)]
    if expired and await _platform_key_works(stripe):
        for attempt in expired:
            await _cancel_without_access(db, attempt)


def _expires_at(attempt: PaymentAttempt) -> str:
    return StripeAttempt(attempt.status, attempt.created_at).expires_at


async def _platform_key_works(stripe: Stripe) -> bool:
    """Check that Stripe still gives us the demo shop's account.

    With a bad key, Stripe can refuse every shop's account as if each had removed this app.
    """
    account_id = stripe.settings.demo_stripe_account_id
    if account_id is None:
        logger.error("Lost Stripe access cannot be confirmed: DEMO_STRIPE_ACCOUNT_ID is not set")
        return False
    try:
        await stripe.get_account(account_id.get_secret_value())
    except StripeError as error:
        logger.error("Lost Stripe access cannot be confirmed: %s", error)
        return False
    return True


async def _cancel_without_access(db: Database, attempt: PaymentAttempt) -> None:
    writes = [
        payment_attempts.set_access_lost(attempt.id),
        *order_status.cancel(owner_id=attempt.owner_id, order_id=attempt.order_id),
    ]
    try:
        await db.batch(writes)
    except Exception as error:
        logger.error("Old order %s failed: %s", attempt.order_id, describe_failure(error))
    else:
        logger.warning("Order %s was closed without access to its Stripe account", attempt.order_id)
