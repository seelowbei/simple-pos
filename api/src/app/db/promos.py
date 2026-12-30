from app.db.database import ConstraintError, Database, Param, Row, Statement
from app.domain.pricing import Promo
from app.domain.promo import PromoCode
from app.domain.times import from_utc_text

COLUMNS = "id, code, type, value, max_uses, used_count, starts_at, ends_at, min_spend_cents, active"


def to_promo_code(row: Row) -> PromoCode:
    return PromoCode(
        id=row["id"],
        code=row["code"],
        promo=Promo(
            type=row["type"],
            value=row["value"],
            active=bool(row["active"]),
            max_uses=row["max_uses"],
            used_count=row["used_count"],
            starts_at=None if row["starts_at"] is None else from_utc_text(row["starts_at"]),
            ends_at=None if row["ends_at"] is None else from_utc_text(row["ends_at"]),
            min_spend_cents=row["min_spend_cents"],
        ),
    )


async def list_all(db: Database, *, owner_id: str) -> list[PromoCode]:
    rows = await db.fetch_all(
        Statement(
            f"SELECT {COLUMNS} FROM promo_codes WHERE owner_id = ? ORDER BY code", (owner_id,)
        )
    )
    return [to_promo_code(row) for row in rows]


def select(*, owner_id: str, promo_id: str) -> Statement:
    return Statement(
        f"SELECT {COLUMNS} FROM promo_codes WHERE id = ? AND owner_id = ?", (promo_id, owner_id)
    )


def select_by_code(*, owner_id: str, code: str) -> Statement:
    return Statement(
        f"SELECT {COLUMNS} FROM promo_codes WHERE owner_id = ? AND code = ?", (owner_id, code)
    )


def insert(*, promo_id: str, owner_id: str, code: str, terms: dict[str, Param]) -> Statement:
    """The keys of `terms` become SQL, so they must be column names from our own code."""
    values: dict[str, Param] = {"id": promo_id, "owner_id": owner_id, "code": code, **terms}
    return Statement(
        f"""
        INSERT INTO promo_codes ({", ".join(values)}) VALUES ({", ".join("?" * len(values))})
        RETURNING {COLUMNS}
        """,
        tuple(values.values()),
    )


def update(*, owner_id: str, promo_id: str, changes: dict[str, Param]) -> Statement:
    """The keys of `changes` become SQL, so they must be column names from our own code."""
    columns = ", ".join(f"{column} = ?" for column in changes)
    return Statement(
        f"UPDATE promo_codes SET {columns} WHERE id = ? AND owner_id = ? RETURNING {COLUMNS}",
        (*changes.values(), promo_id, owner_id),
    )


def claim_use(*, owner_id: str, promo_id: str) -> Statement:
    """Put this in the batch that saves the order. It breaks a constraint at the use limit."""
    return Statement(
        """
        UPDATE promo_codes SET used_count = used_count + 1
        WHERE id = ? AND owner_id = ? AND active = 1
        """,
        (promo_id, owner_id),
    )


def is_repeated_code(error: ConstraintError) -> bool:
    return error.kind == "UNIQUE" and "promo_codes.code" in error.detail


def is_over_limit(error: ConstraintError) -> bool:
    return error.kind == "CHECK" and "used_count <= max_uses" in error.detail
