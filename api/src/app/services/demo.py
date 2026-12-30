import hashlib
import hmac
import logging
from datetime import UTC, datetime, timedelta

from app.config import Settings
from app.db import owners, sessions
from app.db.database import Database, Statement
from app.domain.times import utc_text
from app.errors import AppError, ErrorCode
from app.services.daily_limits import count_today, refuse_over_limit
from app.services.sessions import NewSession, new_session

SESSION_LIFETIME = timedelta(hours=24)
SIGN_INS_PER_DAY = 50

DEMO_OWNER_ID = "demo"
DEMO_SHOP_NAME = "Demo shop"
DEMO_SHOP_ADDRESS = "1 Example Lane, Singapore 000001"
DEMO_GST_REG_NO = "M0-0000000-0"

logger = logging.getLogger(__name__)


async def start_session(db: Database, settings: Settings, client_ip: str | None) -> NewSession:
    limit_key = _limit_key(settings, client_ip)
    session = new_session(SESSION_LIFETIME)
    with refuse_over_limit("Too many demo sign-ins today. Try again tomorrow."):
        await db.batch(
            [
                count_today(limit_key, SIGN_INS_PER_DAY),
                owners.create_demo_owner(
                    owner_id=DEMO_OWNER_ID,
                    shop_name=DEMO_SHOP_NAME,
                    shop_address=DEMO_SHOP_ADDRESS,
                    gst_reg_no=DEMO_GST_REG_NO,
                    created_at=utc_text(datetime.now(UTC)),
                ),
                *_link_stripe(settings),
                sessions.insert(
                    id_hash=session.id_hash,
                    owner_id=DEMO_OWNER_ID,
                    expires_at=session.expires_at,
                ),
            ]
        )
    return session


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
    key = settings.ip_hash_key.get_secret_value().encode()
    return f"demo-sign-in:{hmac.new(key, client_ip.encode(), hashlib.sha256).hexdigest()}"


def _unavailable(reason: str) -> AppError:
    logger.error("Demo sign-in refused: %s", reason)
    return AppError(ErrorCode.INTERNAL_ERROR, "The demo is not available right now.")
