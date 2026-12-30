from dataclasses import fields

from app.db.database import ConstraintError, Database, Param, Row, Statement
from app.domain.shop_settings import ShopSettings

SETTINGS_COLUMNS = tuple(field.name for field in fields(ShopSettings))


def save_google_owner(
    *, owner_id: str, google_sub: str, email: str, shop_name: str, created_at: str
) -> Statement:
    """Create the owner, or only update the email of an existing one."""
    return Statement(
        """
        INSERT INTO owners (id, google_sub, email, shop_name, created_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email
        """,
        (owner_id, google_sub, email, shop_name, created_at),
    )


def create_demo_owner(
    *, owner_id: str, shop_name: str, shop_address: str, gst_reg_no: str, created_at: str
) -> Statement:
    """Create the demo shop, or leave an existing one unchanged."""
    return Statement(
        """
        INSERT INTO owners
          (id, is_demo, shop_name, shop_address, gst_registered, gst_reg_no, created_at)
        VALUES (?, 1, ?, ?, 1, ?, ?)
        ON CONFLICT (id) DO NOTHING
        """,
        (owner_id, shop_name, shop_address, gst_reg_no, created_at),
    )


def select_settings(owner_id: str) -> Statement:
    return Statement(f"SELECT {', '.join(SETTINGS_COLUMNS)} FROM owners WHERE id = ?", (owner_id,))


async def get_settings(db: Database, owner_id: str) -> ShopSettings:
    row = await db.fetch_one(select_settings(owner_id))
    if row is None:
        raise LookupError("The owner does not exist.")
    return to_settings(row)


def update_settings(owner_id: str, changes: dict[str, Param]) -> Statement:
    """Change only the given columns, and return the saved settings."""
    columns = [column for column in SETTINGS_COLUMNS if column in changes]
    values = [changes[column] for column in columns]
    return Statement(
        f"""
        UPDATE owners SET {", ".join(f"{column} = ?" for column in columns)} WHERE id = ?
        RETURNING {", ".join(SETTINGS_COLUMNS)}
        """,
        (*(int(value) if isinstance(value, bool) else value for value in values), owner_id),
    )


def to_settings(row: Row) -> ShopSettings:
    return ShopSettings(**row | {"gst_registered": bool(row["gst_registered"])})


def is_gst_incomplete(error: ConstraintError) -> bool:
    return error.kind == "CHECK" and "gst_registered = 0 OR" in error.detail
