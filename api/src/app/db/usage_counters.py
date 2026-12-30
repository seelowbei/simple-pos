from app.db.database import ConstraintError, Statement


def count_use(*, key: str, day: str, max_count: int, only_if: Statement | None = None) -> Statement:
    """Add one use, only if the query `only_if` finds a row.

    Breaks a constraint, and so fails its batch, when the limit is reached.
    """
    condition = Statement("SELECT 1") if only_if is None else only_if
    return Statement(
        f"""
        INSERT INTO usage_counters (key, day, count, max_count)
        SELECT ?, ?, 1, ? WHERE EXISTS ({condition.sql})
        ON CONFLICT (key, day) DO UPDATE SET count = count + 1, max_count = excluded.max_count
        """,
        (key, day, max_count, *condition.params),
    )


def delete_before(day: str) -> Statement:
    return Statement("DELETE FROM usage_counters WHERE day < ?", (day,))


def is_limit_reached(error: ConstraintError) -> bool:
    return error.kind == "CHECK" and "count <= max_count" in error.detail
