import logging

from app.clients.stripe import Stripe, StripeError
from app.db import owners
from app.db.database import Database
from app.domain.owner import Owner

logger = logging.getLogger(__name__)


async def is_ready(db: Database, stripe: Stripe, owner: Owner) -> bool:
    """Return whether the shop can take Stripe PayNow, which only the demo shop can.

    Ask Stripe first while the account is not ready, in case its webhook was missed.
    """
    if not owner.is_demo:
        return False
    link = await owners.get_stripe_link(db, owner.id)
    if link.linked and link.account_id is not None and link.status != "ready":
        try:
            await refresh(db, stripe, link.account_id)
        except StripeError as error:
            logger.warning("Refreshing a Stripe account failed: %s", error)
            return False
        link = await owners.get_stripe_link(db, owner.id)
    return link.status == "ready"


async def refresh(db: Database, stripe: Stripe, account_id: str) -> None:
    account = await stripe.get_account(account_id)
    await db.batch([owners.save_stripe_status(account_id, account.status)])
