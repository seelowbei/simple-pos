import logging

from app.clients.stripe import Stripe, StripeError, StripeRefused
from app.db import owners
from app.db.database import Database
from app.domain.stripe import StripeAccount, StripeLink
from app.errors import AppError, ErrorCode

NO_ACCESS = "account_invalid"

logger = logging.getLogger(__name__)


async def get_link(db: Database, stripe: Stripe, owner_id: str) -> StripeLink:
    """Return the shop's Stripe status, asking Stripe first while setup is not finished.

    Stripe sends the owner back to the page that reads this, so it must not wait for a webhook.
    """
    link = await owners.get_stripe_link(db, owner_id)
    if not link.linked or link.account_id is None or link.status == "ready":
        return link
    try:
        await refresh(db, stripe, link.account_id)
    except StripeError as error:
        logger.warning("Refreshing a Stripe account failed: %s", error)
        return link
    return await owners.get_stripe_link(db, owner_id)


async def get_saved_link(db: Database, owner_id: str) -> StripeLink:
    return await owners.get_stripe_link(db, owner_id)


async def refresh(db: Database, stripe: Stripe, account_id: str) -> None:
    account = await stripe.get_account(account_id)
    await db.batch([owners.save_stripe_status(account_id, account.status)])


async def connect(db: Database, stripe: Stripe, owner_id: str) -> str:
    """Link the shop's account, or a new one, and return the address where setup continues."""
    settings_page = f"{stripe.settings.app_origin}/settings/payments"
    link = await owners.get_stripe_link(db, owner_id)
    try:
        account = await _find_or_create_account(stripe, link.account_id)
        await db.batch(
            [
                owners.link_stripe(
                    owner_id=owner_id,
                    saved_account_id=link.account_id,
                    account_id=account.id,
                    status=account.status,
                )
            ]
        )
        if account.status != "incomplete":
            return settings_page
        saved = await owners.get_stripe_link(db, owner_id)
        return await stripe.create_onboarding_url(
            saved.account_id or account.id, return_url=settings_page
        )
    except StripeError as error:
        logger.warning("Connecting Stripe failed: %s", error)
        raise AppError(
            ErrorCode.STRIPE_ERROR, "Stripe refused the request or did not answer."
        ) from None


async def disconnect(db: Database, owner_id: str) -> StripeLink:
    await db.batch([owners.disconnect_stripe(owner_id)])
    link = await owners.get_stripe_link(db, owner_id)
    if link.linked:
        message = "A Stripe payment is still open. Finish or cancel that order first."
        raise AppError(ErrorCode.PAYMENTS_PENDING, message)
    return link


async def _find_or_create_account(stripe: Stripe, account_id: str | None) -> StripeAccount:
    if account_id is None:
        return await stripe.create_account()
    try:
        return await stripe.get_account(account_id)
    except StripeRefused as error:
        if error.code != NO_ACCESS:
            raise
        return await stripe.create_account()
