import hashlib
import hmac
import logging
from datetime import UTC, datetime, timedelta

from app.clients.stripe import Stripe
from app.config import Settings
from app.db import owners, payment_attempts, sessions, shop_data
from app.db.database import ConstraintError, Database, Statement
from app.domain.client_ip import limit_group
from app.domain.demo_shop import DEMO_OWNER_ID, DEMO_SHOP
from app.domain.errors import ErrorCode
from app.domain.times import utc_text
from app.domain.user import Role
from app.errors import AppError
from app.services import demo_seed
from app.services.daily_limits import count_today, refuse_over_limit
from app.services.payments import close_live_attempt
from app.services.sessions import NewSession, new_session

SESSION_LIFETIME = timedelta(hours=24)
SIGN_INS_PER_DAY = 50

# Each takes up to 3 calls to Stripe, and Workers Free allows 50 calls per run.
ATTEMPTS_PER_RESET = 15

logger = logging.getLogger(__name__)


async def start_session(
    db: Database, settings: Settings, client_ip: str | None, role: Role
) -> NewSession:
    limit_key = _limit_key(settings, client_ip)
    session = new_session(SESSION_LIFETIME)
    if not await owners.exists(db, DEMO_OWNER_ID):
        await _seed(db)
    with refuse_over_limit("Too many demo sign-ins today. Try again tomorrow."):
        await db.batch(
            [
                count_today(limit_key, SIGN_INS_PER_DAY),
                *_link_stripe(settings),
                sessions.insert_for_demo(
                    id_hash=session.id_hash,
                    shop_id=DEMO_OWNER_ID,
                    role=role,
                    expires_at=session.expires_at,
                ),
            ]
        )
    return session


async def reset(db: Database, stripe: Stripe) -> None:
    """Return the demo shop to its seed data, unless one of its Stripe payments is unresolved."""
    live = await payment_attempts.list_live(
        db, owner_id=DEMO_OWNER_ID, limit=ATTEMPTS_PER_RESET + 1
    )
    for attempt in live[:ATTEMPTS_PER_RESET]:
        try:
            await close_live_attempt(db, stripe, DEMO_OWNER_ID, attempt.order_id)
        except AppError as error:
            if error.code != ErrorCode.ORDER_NOT_PENDING:
                logger.warning("Order %s blocks the reset: %s", attempt.order_id, error.code)
    try:
        await _seed(db)
    except ConstraintError as error:
        if not shop_data.has_live_attempt(error):
            raise
        logger.warning("The demo shop was not reset: a Stripe payment is still open")


async def _seed(db: Database) -> None:
    """Replace the demo shop's data in one batch. It fails if a Stripe payment is still live."""
    now = datetime.now(UTC)
    create = owners.create_demo_owner(
        owner_id=DEMO_OWNER_ID,
        shop_name=DEMO_SHOP.shop_name,
        shop_address=DEMO_SHOP.shop_address,
        gst_reg_no=DEMO_SHOP.gst_reg_no,
        created_at=utc_text(now),
    )
    await db.batch(
        [
            create,
            *shop_data.delete_data(DEMO_OWNER_ID, is_demo=True),
            *demo_seed.insert(DEMO_OWNER_ID, DEMO_SHOP, now),
        ]
    )


def _link_stripe(settings: Settings) -> list[Statement]:
    if not settings.demo_stripe_account_id:
        return []
    account_id = settings.demo_stripe_account_id.get_secret_value()
    return [owners.link_demo_stripe(owner_id=DEMO_OWNER_ID, account_id=account_id)]


def _limit_key(settings: Settings, client_ip: str | None) -> str:
    """Refuse the sign-in when the address cannot be counted, so the limit is never skipped."""
    if not settings.ip_hash_key:
        raise _unavailable("IP_HASH_KEY is not set")
    if not client_ip:
        raise _unavailable("the request has no client IP address")
    try:
        group = limit_group(client_ip)
    except ValueError:
        raise _unavailable("the client IP address could not be read") from None
    key = settings.ip_hash_key.get_secret_value().encode()
    return f"demo-sign-in:{hmac.new(key, group.encode(), hashlib.sha256).hexdigest()}"


def _unavailable(reason: str) -> AppError:
    logger.error("Demo sign-in refused: %s", reason)
    return AppError(ErrorCode.INTERNAL_ERROR, "The demo is not available right now.")
