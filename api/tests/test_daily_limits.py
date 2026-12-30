import asyncio
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient
from rows import item, owner, promo, usage

from app.db.database import ConstraintError, Database, Statement
from app.db.usage_counters import count_use
from app.domain.errors import ErrorCode
from app.domain.times import singapore_day
from app.errors import AppError
from app.services.daily_limits import count_today, refuse_over_limit


def save(db: Database, *statements: Statement) -> None:
    async def save() -> None:
        with refuse_over_limit("Try again tomorrow."):
            await db.batch(statements)

    asyncio.run(save())


def counters(db: Database) -> list[tuple]:
    rows = asyncio.run(db.fetch_all(Statement("SELECT * FROM usage_counters ORDER BY key, day")))
    return [tuple(row.values()) for row in rows]


def test_uses_are_counted_up_to_the_limit(db: Database) -> None:
    save(db, count_today("a", 2))
    save(db, count_today("a", 2))

    with pytest.raises(AppError) as error:
        save(db, count_today("a", 2))

    assert (error.value.code, error.value.message) == (
        ErrorCode.LIMIT_REACHED,
        "Try again tomorrow.",
    )
    assert [row[2:] for row in counters(db)] == [(2, 2)]


def test_a_refused_use_saves_nothing_else_in_the_batch(db: Database) -> None:
    save(db, count_today("a", 1))

    with pytest.raises(AppError):
        save(db, owner(), count_today("a", 1))

    assert asyncio.run(db.fetch_all(Statement("SELECT id FROM owners"))) == []


def test_each_key_and_day_has_its_own_count(db: Database) -> None:
    for key, day in [("a", "2026-01-01"), ("a", "2026-01-02"), ("b", "2026-01-01")]:
        save(db, count_use(key=key, day=day, max_count=1))

    assert counters(db) == [
        ("a", "2026-01-01", 1, 1),
        ("a", "2026-01-02", 1, 1),
        ("b", "2026-01-01", 1, 1),
    ]


def test_a_changed_limit_applies_to_the_same_day(db: Database) -> None:
    save(db, usage(key="a", day="2026-01-01", count=1, max_count=1))

    save(db, count_use(key="a", day="2026-01-01", max_count=2))

    assert counters(db) == [("a", "2026-01-01", 2, 2)]


@pytest.mark.parametrize(
    ("path", "key", "limit", "body"),
    [
        ("/api/items", "demo-items", 100, {"name": "Teh", "price_cents": 100}),
        ("/api/promos", "demo-promos", 200, {"type": "percent", "value": 5}),
    ],
)
def test_only_the_demo_shop_limits_new_items_and_promo_codes(
    open_shop: Callable[..., TestClient],
    db: Database,
    path: str,
    key: str,
    limit: int,
    body: dict[str, Any],
) -> None:
    demo = open_shop(id="demo", google_sub=None, is_demo=1)
    today = singapore_day(datetime.now(UTC))
    save(db, usage(key=key, day=today, count=limit - 1, max_count=limit))

    last, over = demo.post(path, json=body), demo.post(path, json=body)

    assert (last.status_code, over.status_code) == (201, 429)
    assert over.json()["error"]["code"] == "LIMIT_REACHED"
    assert len(demo.get(path).json()) == 1
    assert open_shop(id="other").post(path, json=body).status_code == 201
    assert [row[2] for row in counters(db)] == [limit]


def test_a_refused_item_or_promo_code_is_not_counted(
    open_shop: Callable[..., TestClient], db: Database
) -> None:
    demo = open_shop(id="demo", google_sub=None, is_demo=1)
    save(db, *[item(id=str(number), owner_id="demo") for number in range(100)])
    save(db, promo(owner_id="demo", code="SAVE5"))

    full = demo.post("/api/items", json={"name": "Teh", "price_cents": 100})
    repeated = demo.post("/api/promos", json={"code": "SAVE5", "type": "percent", "value": 5})

    assert (full.status_code, repeated.status_code) == (429, 422)
    assert counters(db) == []


def test_other_broken_constraints_are_not_limits(db: Database) -> None:
    with pytest.raises(ConstraintError):
        save(db, count_today("a", 1), item(owner_id="missing"))


@pytest.mark.parametrize(
    ("hour", "day"), [(15, "2026-01-01"), (16, "2026-01-02")], ids=["23:00", "midnight"]
)
def test_the_day_starts_at_midnight_in_singapore(hour: int, day: str) -> None:
    assert singapore_day(datetime(2026, 1, 1, hour, tzinfo=UTC)) == day
