from app.db.database import Database, Statement
from app.domain.owner import Owner


async def find_owner(db: Database, *, id_hash: str, now: str) -> Owner | None:
    row = await db.fetch_one(
        Statement(
            """
            SELECT o.id, o.is_demo, o.shop_name, o.gst_registered, o.max_discount_percent
            FROM sessions s JOIN owners o ON o.id = s.owner_id
            WHERE s.id_hash = ? AND s.expires_at > ?
            """,
            (id_hash, now),
        )
    )
    if row is None:
        return None
    return Owner(
        id=row["id"],
        is_demo=bool(row["is_demo"]),
        shop_name=row["shop_name"],
        gst_registered=bool(row["gst_registered"]),
        max_discount_percent=row["max_discount_percent"],
    )


def insert_for_google(*, id_hash: str, google_sub: str, expires_at: str) -> Statement:
    return Statement(
        """
        INSERT INTO sessions (id_hash, owner_id, expires_at)
        SELECT ?, id, ? FROM owners WHERE google_sub = ?
        """,
        (id_hash, expires_at, google_sub),
    )


def insert(*, id_hash: str, owner_id: str, expires_at: str) -> Statement:
    return Statement(
        "INSERT INTO sessions (id_hash, owner_id, expires_at) VALUES (?, ?, ?)",
        (id_hash, owner_id, expires_at),
    )


def delete(*, id_hash: str, owner_id: str) -> Statement:
    return Statement("DELETE FROM sessions WHERE id_hash = ? AND owner_id = ?", (id_hash, owner_id))


def delete_expired(now: str) -> Statement:
    return Statement("DELETE FROM sessions WHERE expires_at <= ?", (now,))
