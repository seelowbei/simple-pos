from app.db.database import ConstraintError, Database, Row, Statement
from app.domain.team import MAX_TEAM, Invitation, ReceivedInvitation

COLUMNS = "id, email, sent_at, expires_at"


def to_invitation(row: Row) -> Invitation:
    return Invitation(**row)


async def list_for_shop(db: Database, shop_id: str) -> list[Invitation]:
    """List the shop's invitations, including expired ones."""
    rows = await db.fetch_all(
        Statement(
            f"SELECT {COLUMNS} FROM invitations WHERE shop_id = ? ORDER BY created_at, id",
            (shop_id,),
        )
    )
    return [to_invitation(row) for row in rows]


async def list_open(db: Database, *, email: str, now: str) -> list[ReceivedInvitation]:
    rows = await db.fetch_all(
        Statement(
            """
            SELECT i.id, o.shop_name, i.expires_at
            FROM invitations i JOIN owners o ON o.id = i.shop_id
            WHERE i.email = ? AND i.expires_at > ?
            ORDER BY i.created_at, i.id
            """,
            (email, now),
        )
    )
    return [ReceivedInvitation(**row) for row in rows]


def select(*, shop_id: str, invitation_id: str) -> Statement:
    return Statement(
        f"SELECT {COLUMNS} FROM invitations WHERE id = ? AND shop_id = ?", (invitation_id, shop_id)
    )


def insert(
    *, invitation_id: str, shop_id: str, email: str, sent_at: str, expires_at: str
) -> Statement:
    """Matches no rows when the shop's members and invitations have reached the limit.

    Breaks a constraint when the address already has an invitation to this shop.
    """
    return Statement(
        f"""
        INSERT INTO invitations (id, shop_id, email, created_at, sent_at, expires_at)
        SELECT ?, ?, ?, ?, ?, ?
        WHERE (SELECT COUNT(*) FROM memberships WHERE shop_id = ?)
          + (SELECT COUNT(*) FROM invitations WHERE shop_id = ?) < ?
        RETURNING {COLUMNS}
        """,
        (invitation_id, shop_id, email, sent_at, sent_at, expires_at, shop_id, shop_id, MAX_TEAM),
    )


def renew(*, shop_id: str, invitation_id: str, sent_at: str, expires_at: str) -> Statement:
    return Statement(
        f"""
        UPDATE invitations SET sent_at = ?, expires_at = ? WHERE id = ? AND shop_id = ?
        RETURNING {COLUMNS}
        """,
        (sent_at, expires_at, invitation_id, shop_id),
    )


def cancel(*, shop_id: str, invitation_id: str) -> Statement:
    return Statement(
        "DELETE FROM invitations WHERE id = ? AND shop_id = ? RETURNING id",
        (invitation_id, shop_id),
    )


def decline(*, invitation_id: str, email: str) -> Statement:
    return Statement(
        "DELETE FROM invitations WHERE id = ? AND email = ? RETURNING id", (invitation_id, email)
    )


def delete_accepted(*, invitation_id: str, user_id: str, email: str, now: str) -> Statement:
    """Matches no rows unless the user is now a member of the shop."""
    return Statement(
        """
        DELETE FROM invitations
        WHERE id = ? AND email = ? AND expires_at > ? AND EXISTS (
          SELECT 1 FROM memberships m WHERE m.shop_id = invitations.shop_id AND m.user_id = ?
        )
        RETURNING shop_id
        """,
        (invitation_id, email, now, user_id),
    )


def delete_expired_before(moment: str) -> Statement:
    return Statement("DELETE FROM invitations WHERE expires_at <= ?", (moment,))


def is_duplicate(error: ConstraintError) -> bool:
    return error.kind == "UNIQUE" and "invitations.email" in error.detail
