import hashlib
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime

from app.db import owners, usage_counters
from app.db.database import ConstraintError, Database, Statement
from app.domain.errors import ErrorCode
from app.domain.times import singapore_day
from app.errors import AppError


async def owner_key(db: Database, name: str, owner_id: str) -> str:
    """Count by Google account: deleting it and signing in again makes a shop with a new ID."""
    google_sub = await owners.get_google_sub(db, owner_id)
    return f"{name}:{hashlib.sha256(google_sub.encode()).hexdigest()}"


def count_today(key: str, max_count: int, *, only_if: Statement | None = None) -> Statement:
    """Put this in the batch it limits, so a refused use saves nothing.

    A write that matches no rows does not stop the batch. To count only a write that worked, put
    this after it and pass a query that finds what it saved, or before it with the same condition.
    """
    day = singapore_day(datetime.now(UTC))
    return usage_counters.count_use(key=key, day=day, max_count=max_count, only_if=only_if)


async def delete_old_counts(db: Database) -> None:
    """Delete the counts of past days, whose keys include hashed IP addresses and Google IDs."""
    today = singapore_day(datetime.now(UTC))
    await db.batch([usage_counters.delete_before(today)])


@contextmanager
def refuse_over_limit(message: str) -> Iterator[None]:
    """Wrap a batch that holds `count_today`, to return `LIMIT_REACHED` with this message."""
    try:
        yield
    except ConstraintError as error:
        if usage_counters.is_limit_reached(error):
            raise AppError(ErrorCode.LIMIT_REACHED, message) from error
        raise
