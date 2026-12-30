import logging
from collections.abc import Awaitable, Callable

from app.clients.stripe import Stripe
from app.db.database import Database
from app.services import daily_limits, demo, sessions, team, unpaid_orders
from app.services.failures import describe_failure

# These must match the crons in wrangler.jsonc. Times are UTC, so the second is 04:00 in Singapore.
EVERY_10_MINUTES = "*/10 * * * *"
NIGHTLY = "0 20 * * *"

logger = logging.getLogger(__name__)


async def run(cron: str, db: Database, stripe: Stripe) -> None:
    """Run the jobs of one schedule. A job that fails does not stop the next one."""
    jobs: dict[str, dict[str, Callable[[], Awaitable[None]]]] = {
        EVERY_10_MINUTES: {
            "Cancelling old orders": lambda: unpaid_orders.cancel_old(db, stripe),
        },
        NIGHTLY: {
            "Deleting expired sessions": lambda: sessions.delete_expired(db),
            "Deleting old usage counters": lambda: daily_limits.delete_old_counts(db),
            "Deleting old invitations": lambda: team.delete_old_invitations(db),
            "Resetting the demo shop": lambda: demo.reset(db, stripe),
        },
    }
    if cron not in jobs:
        logger.error("No job has the schedule %s", cron)
        return
    for name, job in jobs[cron].items():
        try:
            await job()
        except Exception as error:
            logger.error("%s failed: %s", name, describe_failure(error))
