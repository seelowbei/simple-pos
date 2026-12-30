from app.db.database import Database, Statement
from app.domain.owner import Owner
from app.domain.user import Role, User


async def find_user(db: Database, *, id_hash: str, now: str) -> User | None:
    """Find who is signed in. Without a membership of the session's shop, `shop` is empty."""
    row = await db.fetch_one(
        Statement(
            """
            SELECT s.user_id, u.email, COALESCE(m.role, s.demo_role) AS role,
              o.id AS shop_id, o.is_demo, o.shop_name, o.gst_registered, o.max_discount_percent
            FROM member_sessions s
            LEFT JOIN users u ON u.id = s.user_id
            LEFT JOIN memberships m ON m.user_id = s.user_id AND m.shop_id = s.shop_id
            LEFT JOIN owners o ON o.id = s.shop_id
              AND (m.role IS NOT NULL OR (s.demo_role IS NOT NULL AND o.is_demo = 1))
            WHERE s.id_hash = ? AND s.expires_at > ?
            """,
            (id_hash, now),
        )
    )
    if row is None:
        return None
    if row["shop_id"] is None:
        return User(id=row["user_id"], email=row["email"], shop=None, role=None)
    shop = Owner(
        id=row["shop_id"],
        is_demo=bool(row["is_demo"]),
        shop_name=row["shop_name"],
        gst_registered=bool(row["gst_registered"]),
        max_discount_percent=row["max_discount_percent"],
    )
    return User(id=row["user_id"], email=row["email"], shop=shop, role=row["role"])


def insert_for_google(*, id_hash: str, google_sub: str, expires_at: str) -> Statement:
    """Start in the user's own shop, or else the one they joined first."""
    return Statement(
        """
        INSERT INTO member_sessions (id_hash, user_id, shop_id, expires_at)
        SELECT ?, u.id, (
          SELECT shop_id FROM memberships WHERE user_id = u.id
          ORDER BY role = 'owner' DESC, joined_at, shop_id LIMIT 1
        ), ?
        FROM users u WHERE u.google_sub = ?
        """,
        (id_hash, expires_at, google_sub),
    )


def insert_for_demo(*, id_hash: str, shop_id: str, role: Role, expires_at: str) -> Statement:
    return Statement(
        """
        INSERT INTO member_sessions (id_hash, shop_id, demo_role, expires_at)
        VALUES (?, ?, ?, ?)
        """,
        (id_hash, shop_id, role, expires_at),
    )


def open_shop(*, id_hash: str, shop_id: str) -> Statement:
    """Matches no rows if the session's user is not a member of the shop."""
    return Statement(
        """
        UPDATE member_sessions SET shop_id = ?
        WHERE id_hash = ? AND EXISTS (
          SELECT 1 FROM memberships m WHERE m.shop_id = ? AND m.user_id = member_sessions.user_id
        )
        RETURNING shop_id
        """,
        (shop_id, id_hash, shop_id),
    )


def open_invited_shop(*, id_hash: str, invitation_id: str, email: str, now: str) -> Statement:
    """Open the shop of an accepted invitation. Matches no rows without the membership."""
    return Statement(
        """
        UPDATE member_sessions SET shop_id = i.shop_id
        FROM invitations i JOIN memberships m ON m.shop_id = i.shop_id
        WHERE member_sessions.id_hash = ? AND m.user_id = member_sessions.user_id
          AND i.id = ? AND i.email = ? AND i.expires_at > ?
        """,
        (id_hash, invitation_id, email, now),
    )


def delete(id_hash: str) -> Statement:
    return Statement("DELETE FROM member_sessions WHERE id_hash = ?", (id_hash,))


def delete_all_of_user(user_id: str) -> list[Statement]:
    """Also clear `sessions` of the user's own shop, or a rollback would bring them back."""
    return [
        Statement("DELETE FROM member_sessions WHERE user_id = ?", (user_id,)),
        Statement(
            """
            DELETE FROM sessions WHERE owner_id IN (
              SELECT shop_id FROM memberships WHERE user_id = ? AND role = 'owner'
            )
            """,
            (user_id,),
        ),
    ]


def delete_expired(now: str) -> list[Statement]:
    """Also clear `sessions`, which only the code from before memberships reads."""
    return [
        Statement("DELETE FROM member_sessions WHERE expires_at <= ?", (now,)),
        Statement("DELETE FROM sessions WHERE expires_at <= ?", (now,)),
    ]
