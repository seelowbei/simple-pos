from dataclasses import asdict

from fastapi import APIRouter

from app.dependencies import CurrentOwner, CurrentSettings, Db, MailjetClient, UnlockedOwner
from app.domain.errors import ErrorCode
from app.domain.team import Invitation
from app.routers.responses import OWNER_READ, OWNER_WRITE, errors
from app.schemas.team import InvitationCreate, SentInvitationOut, TeamOut
from app.services import team

router = APIRouter(tags=["team"])

TEAM_WRITE = (*OWNER_WRITE, ErrorCode.DEMO_LOCKED)


def sent_out(invitation: Invitation, email_sent: bool) -> SentInvitationOut:
    return SentInvitationOut(**asdict(invitation), email_sent=email_sent)


@router.get("/team", responses=errors(*OWNER_READ))
async def get_team(owner: CurrentOwner, db: Db) -> TeamOut:
    return TeamOut(**asdict(await team.get_team(db, owner)))


@router.post(
    "/team/invitations",
    status_code=201,
    responses=errors(*TEAM_WRITE, ErrorCode.VALIDATION, ErrorCode.LIMIT_REACHED),
)
async def invite_cashier(
    body: InvitationCreate,
    owner: UnlockedOwner,
    settings: CurrentSettings,
    db: Db,
    mailjet: MailjetClient,
) -> SentInvitationOut:
    return sent_out(*await team.invite(db, settings, mailjet, owner, body.email))


@router.post(
    "/team/invitations/{invitation_id}/resend",
    responses=errors(
        *TEAM_WRITE, ErrorCode.NOT_FOUND, ErrorCode.VALIDATION, ErrorCode.LIMIT_REACHED
    ),
)
async def resend_invitation(
    invitation_id: str,
    owner: UnlockedOwner,
    settings: CurrentSettings,
    db: Db,
    mailjet: MailjetClient,
) -> SentInvitationOut:
    return sent_out(*await team.resend(db, settings, mailjet, owner, invitation_id))


@router.delete(
    "/team/invitations/{invitation_id}",
    status_code=204,
    responses=errors(*TEAM_WRITE, ErrorCode.NOT_FOUND, ErrorCode.VALIDATION),
)
async def cancel_invitation(invitation_id: str, owner: UnlockedOwner, db: Db) -> None:
    await team.cancel_invitation(db, owner.id, invitation_id)


@router.delete(
    "/team/members/{user_id}",
    status_code=204,
    responses=errors(*TEAM_WRITE, ErrorCode.NOT_FOUND, ErrorCode.VALIDATION),
)
async def remove_cashier(user_id: str, owner: UnlockedOwner, db: Db) -> None:
    await team.remove_cashier(db, owner.id, user_id)
