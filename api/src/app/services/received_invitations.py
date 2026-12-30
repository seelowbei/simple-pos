from datetime import UTC, datetime

from app.db import invitations, memberships, sessions
from app.db.database import Database
from app.domain.team import ReceivedInvitation, normal_email
from app.domain.times import utc_text
from app.domain.user import User
from app.services.sessions import hash_session_id
from app.services.team import invitation_not_found


async def list_open(db: Database, user: User) -> list[ReceivedInvitation]:
    if user.email is None:
        return []
    return await invitations.list_open(
        db, email=normal_email(user.email), now=utc_text(datetime.now(UTC))
    )


async def accept(db: Database, user: User, session_id: str, invitation_id: str) -> None:
    """Join the shop as a cashier and make it the session's current one."""
    now = utc_text(datetime.now(UTC))
    invited = {"invitation_id": invitation_id, "email": normal_email(user.email), "now": now}
    [*_, accepted] = await db.batch(
        [
            memberships.add_invited(user_id=user.id, **invited),
            sessions.open_invited_shop(id_hash=hash_session_id(session_id), **invited),
            invitations.delete_accepted(user_id=user.id, **invited),
        ]
    )
    if not accepted.rows:
        raise invitation_not_found()


async def decline(db: Database, user: User, invitation_id: str) -> None:
    [deleted] = await db.batch(
        [invitations.decline(invitation_id=invitation_id, email=normal_email(user.email))]
    )
    if not deleted.rows:
        raise invitation_not_found()
