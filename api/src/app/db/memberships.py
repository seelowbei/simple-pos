from app.db.database import Database, Statement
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
