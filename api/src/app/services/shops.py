import logging
from datetime import UTC, datetime
from uuid import uuid4

from app.clients.mailjet import Mailjet, MailjetError
from app.config import Settings
from app.db import memberships, owners, sessions
from app.db.database import Database
from app.domain.errors import ErrorCode
from app.domain.google_login import default_shop_name
from app.domain.times import utc_text
from app.domain.user import Account, Membership, User
from app.domain.welcome_email import write_welcome_email
from app.errors import AppError
from app.services import emails
from app.services.sessions import hash_session_id

logger = logging.getLogger(__name__)


async def list_for_user(db: Database, user: User) -> list[Membership]:
    if user.id is not None:
        return await memberships.list_for_user(db, user.id)
    if user.shop is None or user.role is None:
        return []
    return [Membership(shop_id=user.shop.id, shop_name=user.shop.shop_name, role=user.role)]


async def create_own(
    db: Database, settings: Settings, mailjet: Mailjet, account: Account, session_id: str
) -> None:
    """Create the user's own shop and make it the session's current one."""
    shop_id = str(uuid4())
    created, *_ = await db.batch(
        [
            owners.create_for_user(
                owner_id=shop_id,
                user_id=account.id,
                shop_name=default_shop_name(account.email),
                created_at=utc_text(datetime.now(UTC)),
            ),
            memberships.add_owner(shop_id=shop_id, user_id=account.id),
            sessions.open_shop(id_hash=hash_session_id(session_id), shop_id=shop_id),
        ]
    )
    if not created.rows:
        raise AppError(ErrorCode.VALIDATION, "You already have your own shop.")
    await send_welcome(settings, mailjet, account.email)


async def switch(db: Database, session_id: str, shop_id: str) -> None:
    [opened] = await db.batch(
        [sessions.open_shop(id_hash=hash_session_id(session_id), shop_id=shop_id)]
    )
    if not opened.rows:
        raise _not_found()


async def leave(db: Database, account: Account, shop_id: str) -> None:
    [deleted] = await db.batch([memberships.delete_cashier(shop_id=shop_id, user_id=account.id)])
    if not deleted.rows:
        raise _not_found()


async def send_welcome(settings: Settings, mailjet: Mailjet, address: str) -> None:
    """Email a new owner. A failed send is only logged, because the shop already exists."""
    try:
        content = write_welcome_email(settings.app_origin)
        await emails.send(settings, mailjet, settings.welcome_sender_address, address, content)
    except MailjetError as error:
        logger.error("Welcome email failed: %s", error)


def _not_found() -> AppError:
    return AppError(ErrorCode.NOT_FOUND, "This shop was not found.")
