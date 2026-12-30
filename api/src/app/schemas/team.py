from pydantic import BaseModel

from app.domain.user import Role
from app.schemas.common import EmailAddress, RequestBody, Timestamp


class TeamMemberOut(BaseModel):
    user_id: str
    email: str
    role: Role
    joined_at: Timestamp


class InvitationOut(BaseModel):
    id: str
    email: str
    sent_at: Timestamp
    expires_at: Timestamp


class SentInvitationOut(InvitationOut):
    """The invitation is valid even if `email_sent` is false."""

    email_sent: bool


class TeamOut(BaseModel):
    """`invitations` includes expired ones, which can be sent again."""

    members: list[TeamMemberOut]
    invitations: list[InvitationOut]


class InvitationCreate(RequestBody):
    email: EmailAddress
