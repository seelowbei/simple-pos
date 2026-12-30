from collections.abc import Sequence

from app.db.database import Database, Param, Row, Statement
from app.domain.item import Item

COLUMNS = "id, name, sku, price_cents, image_id, active"


def to_item(row: Row) -> Item:
    return Item(**row | {"active": bool(row["active"])})


async def list_all(db: Database, *, owner_id: str) -> list[Item]:
    rows = await db.fetch_all(
        Statement(
            f"SELECT {COLUMNS} FROM items WHERE owner_id = ? ORDER BY name COLLATE NOCASE, id",
            (owner_id,),
        )
    )
    return [to_item(row) for row in rows]


def select(*, owner_id: str, item_id: str) -> Statement:
    return Statement(
        f"SELECT {COLUMNS} FROM items WHERE id = ? AND owner_id = ?", (item_id, owner_id)
    )


def select_on_sale(*, owner_id: str, item_ids: Sequence[str]) -> Statement:
    marks = ", ".join("?" * len(item_ids))
    return Statement(
        f"SELECT {COLUMNS} FROM items WHERE owner_id = ? AND active = 1 AND id IN ({marks})",
        (owner_id, *item_ids),
    )


def insert(
    *,
    item_id: str,
    owner_id: str,
    name: str,
    sku: str | None,
    price_cents: int,
    image_id: str | None = None,
) -> Statement:
    return Statement(
        f"""
        INSERT INTO items (id, owner_id, name, sku, price_cents, image_id)
        VALUES (?, ?, ?, ?, ?, ?)
        RETURNING {COLUMNS}
        """,
        (item_id, owner_id, name, sku, price_cents, image_id),
    )


def update(*, owner_id: str, item_id: str, changes: dict[str, Param]) -> Statement:
    """The keys of `changes` become SQL, so they must be column names from our own code."""
    columns = ", ".join(f"{column} = ?" for column in changes)
    return Statement(
        f"UPDATE items SET {columns} WHERE id = ? AND owner_id = ? RETURNING {COLUMNS}",
        (*changes.values(), item_id, owner_id),
    )
