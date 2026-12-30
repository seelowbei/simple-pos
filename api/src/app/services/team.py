import logging
from datetime import UTC, datetime
from uuid import uuid4

from app.clients.mailjet import Mailjet, MailjetError
from app.config import Settings
from app.db import invitations, memberships
from app.db.database import ConstraintError, Database, Statement
from app.domain.errors import ErrorCode
from app.domain.invitation_email import write_invitation_email
from app.domain.owner import Owner
from app.domain.team import (
    EXPIRED_INVITATION_KEPT,
    INVITATION_LIFETIME,
    MAX_INVITATION_EMAILS_PER_DAY,
    MAX_TEAM,
    Invitation,
    Team,
    normal_email,
    sample_team,
)
from app.domain.times import utc_text
from app.errors import AppError
from app.services import emails
from app.services.daily_limits import count_today, owner_key, refuse_over_limit

logger = logging.getLogger(__name__)

TOO_MANY_EMAILS = "The shop has sent all its invitation emails for today. Try again tomorrow."


async def get_team(db: Database, owner: Owner) -> Team:
    if owner.is_demo:
        return sample_team(datetime.now(UTC))
    return Team(
        members=await memberships.list_for_shop(db, owner.id),
        invitations=await invitations.list_for_shop(db, owner.id),
    )


async def invite(
    db: Database, settings: Settings, mailjet: Mailjet, owner: Owner, address: str
) -> tuple[Invitation, bool]:
    """Save the invitation, and return it with whether its email was sent."""
    email = normal_email(address)
    if any(normal_email(member.email) == email for member in (await get_team(db, owner)).members):
        raise AppError(ErrorCode.VALIDATION, "This person is already in the shop.")

    now = datetime.now(UTC)
    invitation_id = str(uuid4())
    insert = invitations.insert(
        invitation_id=invitation_id,
        shop_id=owner.id,
        email=email,
        sent_at=utc_text(now),
        expires_at=utc_text(now + INVITATION_LIFETIME),
    )
    count_email = await _count_email(db, owner, invitation_id)
    try:
        with refuse_over_limit(TOO_MANY_EMAILS):
            saved, _ = await db.batch([insert, count_email])
    except ConstraintError as error:
        if not invitations.is_duplicate(error):
            raise
        message = "This address already has an invitation. Send it again instead."
        raise AppError(ErrorCode.VALIDATION, message) from None
    if not saved.rows:
        message = f"A shop can have at most {MAX_TEAM} members and invitations."
        raise AppError(ErrorCode.LIMIT_REACHED, message)

    invitation = invitations.to_invitation(saved.rows[0])
    return invitation, await _send(settings, mailjet, owner, invitation)


async def resend(
    db: Database, settings: Settings, mailjet: Mailjet, owner: Owner, invitation_id: str
) -> tuple[Invitation, bool]:
    """Renew the invitation, and return it with whether its email was sent."""
    now = datetime.now(UTC)
    renew = invitations.renew(
        shop_id=owner.id,
        invitation_id=invitation_id,
        sent_at=utc_text(now),
        expires_at=utc_text(now + INVITATION_LIFETIME),
    )
    count_email = await _count_email(db, owner, invitation_id)
    with refuse_over_limit(TOO_MANY_EMAILS):
        saved, _ = await db.batch([renew, count_email])
    if not saved.rows:
        raise invitation_not_found()
    invitation = invitations.to_invitation(saved.rows[0])
    return invitation, await _send(settings, mailjet, owner, invitation)


async def cancel_invitation(db: Database, shop_id: str, invitation_id: str) -> None:
    [deleted] = await db.batch([invitations.cancel(shop_id=shop_id, invitation_id=invitation_id)])
    if not deleted.rows:
        raise invitation_not_found()


async def remove_cashier(db: Database, shop_id: str, user_id: str) -> None:
    [deleted] = await db.batch([memberships.delete_cashier(shop_id=shop_id, user_id=user_id)])
    if not deleted.rows:
        raise AppError(ErrorCode.NOT_FOUND, "This cashier was not found.")


async def delete_old_invitations(db: Database) -> None:
    moment = utc_text(datetime.now(UTC) - EXPIRED_INVITATION_KEPT)
    await db.batch([invitations.delete_expired_before(moment)])


def invitation_not_found() -> AppError:
    return AppError(ErrorCode.NOT_FOUND, "This invitation was not found.")


async def _count_email(db: Database, owner: Owner, invitation_id: str) -> Statement:
    """Count the email only if the invitation was saved. Put this after the write that saves it."""
    return count_today(
        await owner_key(db, "invitation-emails", owner.id),
        MAX_INVITATION_EMAILS_PER_DAY,
        only_if=invitations.select(shop_id=owner.id, invitation_id=invitation_id),
    )


async def _send(settings: Settings, mailjet: Mailjet, owner: Owner, invitation: Invitation) -> bool:
    content = write_invitation_email(
        shop_name=owner.shop_name,
        address=invitation.email,
        expires_at=invitation.expires_at,
        url=settings.app_origin,
    )
    sender = settings.welcome_sender_address
    try:
        await emails.send(settings, mailjet, sender, invitation.email, content)
    except MailjetError as error:
        logger.error("Invitation email failed: %s", error)
        return False
    return True
