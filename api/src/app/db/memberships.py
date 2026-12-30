from app.db.database import Database, Statement
from app.domain.team import TeamMember
from app.domain.user import Membership


def add_missing_owner(google_sub: str) -> Statement:
    """Make the user the owner of the shop saved with the same Google account.

    This also covers shops from before memberships, and any that the old code creates.
    """
    return Statement(
        """
        INSERT INTO memberships (shop_id, user_id, role, joined_at)
        SELECT o.id, u.id, 'owner', o.created_at
        FROM owners o JOIN users u ON u.google_sub = o.google_sub
        WHERE o.google_sub = ?
        ON CONFLICT DO NOTHING
        """,
        (google_sub,),
    )


def add_owner(*, shop_id: str, user_id: str) -> Statement:
    """Matches no rows if the shop was not created."""
    return Statement(
        """
        INSERT INTO memberships (shop_id, user_id, role, joined_at)
        SELECT id, ?, 'owner', created_at FROM owners WHERE id = ?
        """,
        (user_id, shop_id),
    )


def add_invited(*, invitation_id: str, user_id: str, email: str, now: str) -> Statement:
    """Make the user a cashier if the invitation is for this address and has not expired.

    Someone who is already a member keeps their role.
    """
    return Statement(
        """
        INSERT INTO memberships (shop_id, user_id, role, joined_at)
        SELECT shop_id, ?, 'cashier', ? FROM invitations
        WHERE id = ? AND email = ? AND expires_at > ?
        ON CONFLICT (shop_id, user_id) DO NOTHING
        """,
        (user_id, now, invitation_id, email, now),
    )


def delete_cashier(*, shop_id: str, user_id: str) -> Statement:
    """Matches no rows for the owner, who cannot be removed or leave."""
    return Statement(
        """
        DELETE FROM memberships WHERE shop_id = ? AND user_id = ? AND role = 'cashier'
        RETURNING user_id
        """,
        (shop_id, user_id),
    )


async def list_for_shop(db: Database, shop_id: str) -> list[TeamMember]:
    """List the shop's members, with the owner first."""
    rows = await db.fetch_all(
        Statement(
            """
            SELECT m.user_id, u.email, m.role, m.joined_at
            FROM memberships m JOIN users u ON u.id = m.user_id
            WHERE m.shop_id = ?
            ORDER BY m.role = 'owner' DESC, m.joined_at, m.user_id
            """,
            (shop_id,),
        )
    )
    return [TeamMember(**row) for row in rows]


async def list_for_user(db: Database, user_id: str) -> list[Membership]:
    """List the user's shops, with their own first."""
    rows = await db.fetch_all(
        Statement(
            """
            SELECT m.shop_id, o.shop_name, m.role
            FROM memberships m JOIN owners o ON o.id = m.shop_id
            WHERE m.user_id = ?
            ORDER BY m.role = 'owner' DESC, m.joined_at, m.shop_id
            """,
            (user_id,),
        )
    )
    return [Membership(**row) for row in rows]


async def find_owned_shop(db: Database, user_id: str) -> str | None:
    row = await db.fetch_one(
        Statement(
            "SELECT shop_id FROM memberships WHERE user_id = ? AND role = 'owner'", (user_id,)
        )
    )
    return row["shop_id"] if row else None
