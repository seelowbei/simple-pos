from dataclasses import dataclass
from datetime import datetime, timedelta

from app.domain.times import utc_text
from app.domain.user import Role

MAX_TEAM = 20
MAX_INVITATION_EMAILS_PER_DAY = 20
INVITATION_LIFETIME = timedelta(days=7)
EXPIRED_INVITATION_KEPT = timedelta(days=7)


@dataclass(frozen=True, slots=True)
class TeamMember:
    user_id: str
    email: str
    role: Role
    joined_at: str


@dataclass(frozen=True, slots=True)
class Invitation:
    """An invitation as the shop's owner sees it. It may have expired."""

    id: str
    email: str
    sent_at: str
    expires_at: str


@dataclass(frozen=True, slots=True)
class Team:
    members: list[TeamMember]
    invitations: list[Invitation]


@dataclass(frozen=True, slots=True)
class ReceivedInvitation:
    """An open invitation as the invited person sees it."""

    id: str
    shop_name: str
    expires_at: str


def normal_email(email: str) -> str:
    """The form in which invitations store and match an address. Only the case is ignored."""
    return email.lower()


def sample_team(now: datetime) -> Team:
    """The demo shop's team. It is not in the database, and its invitation never expires."""
    sent = now - timedelta(days=1)
    return Team(
        members=[
            TeamMember("demo-owner", "owner@example.com", "owner", "2026-01-05T02:00:00Z"),
            TeamMember("demo-cashier-1", "aisha@example.com", "cashier", "2026-02-02T02:00:00Z"),
            TeamMember("demo-cashier-2", "wei.ming@example.com", "cashier", "2026-06-15T02:00:00Z"),
        ],
        invitations=[
            Invitation(
                id="demo-invitation",
                email="priya@example.com",
                sent_at=utc_text(sent),
                expires_at=utc_text(sent + INVITATION_LIFETIME),
            )
        ],
    )
