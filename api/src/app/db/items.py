from collections.abc import Sequence

from app.db.database import Database, Param, Row, Statement
from app.domain.item import MAX_ACTIVE_ITEMS, MAX_ITEMS, Item

COLUMNS = "id, name, sku, price_cents, image_id, active"
HAS_ROOM = "(SELECT COUNT(*) FROM items WHERE owner_id = ? AND active = 1) < ?"
HAS_ROOM_IN_TOTAL = "(SELECT COUNT(*) FROM items WHERE owner_id = ?) < ?"


def to_item(row: Row) -> Item:
    flags: Row = {"active": bool(row["active"])}
    return Item(**row | flags)


async def list_all(db: Database, *, owner_id: str) -> list[Item]:
    rows = await db.fetch_all(
        Statement(
            f"SELECT {COLUMNS} FROM items WHERE owner_id = ? ORDER BY name COLLATE NOCASE, id",
            (owner_id,),
        )
    )
    return [to_item(row) for row in rows]


async def count_all(db: Database, *, owner_id: str) -> int:
    [row] = await db.fetch_all(
        Statement("SELECT COUNT(*) AS total FROM items WHERE owner_id = ?", (owner_id,))
    )
    total: int = row["total"]
    return total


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
    """Matches no rows when the shop already has the most active items, or the most items."""
    return Statement(
        f"""
        INSERT INTO items (id, owner_id, name, sku, price_cents, image_id)
        SELECT ?, ?, ?, ?, ?, ? WHERE {HAS_ROOM} AND {HAS_ROOM_IN_TOTAL}
        RETURNING {COLUMNS}
        """,
        (
            *(item_id, owner_id, name, sku, price_cents, image_id),
            *(owner_id, MAX_ACTIVE_ITEMS, owner_id, MAX_ITEMS),
        ),
    )


def update(*, owner_id: str, item_id: str, changes: dict[str, Param]) -> Statement:
    """The keys of `changes` become SQL, so they must be column names from our own code.

    Showing a hidden item matches no rows when the shop already has the most active items.
    """
    columns = ", ".join(f"{column} = ?" for column in changes)
    where = "id = ? AND owner_id = ?"
    params = (*changes.values(), item_id, owner_id)
    if changes.get("active"):
        where += f" AND (active = 1 OR {HAS_ROOM})"
        params += (owner_id, MAX_ACTIVE_ITEMS)
    return Statement(f"UPDATE items SET {columns} WHERE {where} RETURNING {COLUMNS}", params)
