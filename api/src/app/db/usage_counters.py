from app.db.database import ConstraintError, Statement


def count_use(*, key: str, day: str, max_count: int) -> Statement:
    """Add one use. Breaks a constraint, and so fails its batch, when the limit is reached."""
    return Statement(
        """
        INSERT INTO usage_counters (key, day, count, max_count) VALUES (?, ?, 1, ?)
        ON CONFLICT (key, day) DO UPDATE SET count = count + 1, max_count = excluded.max_count
        """,
        (key, day, max_count),
    )


def delete_before(day: str) -> Statement:
    return Statement("DELETE FROM usage_counters WHERE day < ?", (day,))


def is_limit_reached(error: ConstraintError) -> bool:
    return error.kind == "CHECK" and "count <= max_count" in error.detail
