import secrets
from datetime import date
from typing import Any
from uuid import uuid4

from app.db import promos
from app.db.database import ConstraintError, Database, Param, Result
from app.domain.errors import ErrorCode
from app.domain.owner import Owner
from app.domain.pricing import PromoType, normalize_promo_code
from app.domain.promo import PromoCode
from app.domain.times import singapore_day_end, singapore_day_start
from app.errors import AppError
from app.services.daily_limits import count_today, refuse_over_limit

# Leaves out characters that look alike: 0 and O, 1, I and L.
CODE_CHARACTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
CODE_LENGTH = 8
DEMO_PROMOS_PER_DAY = 200


async def list_promos(db: Database, owner_id: str) -> list[PromoCode]:
    return await promos.list_all(db, owner_id=owner_id)


async def create_promo(
    db: Database,
    owner: Owner,
    *,
    code: str | None,
    type: PromoType,
    value: int,
    max_uses: int | None,
    starts_on: date | None,
    ends_on: date | None,
    min_spend_cents: int,
) -> PromoCode:
    """Save a new code, or generate one if none is given."""
    insert = promos.insert(
        promo_id=str(uuid4()),
        owner_id=owner.id,
        code=normalize_promo_code(code) if code else _generate_code(),
        terms={
            "type": type,
            "value": value,
            "max_uses": max_uses,
            "min_spend_cents": min_spend_cents,
            **_day_columns(starts_on, ends_on),
        },
    )
    writes = [insert]
    if owner.is_demo:
        # Last, so a repeated code fails on its key and not on the limit.
        writes.append(count_today("demo-promos", DEMO_PROMOS_PER_DAY))
    try:
        with refuse_over_limit("The demo shop has reached its limit of new codes for today."):
            created, *_ = await db.batch(writes)
    except ConstraintError as error:
        if promos.is_repeated_code(error):
            message = "The shop already has this code. Use another one."
            raise AppError(ErrorCode.VALIDATION, message) from error
        raise
    return _found(created)


async def update_promo(
    db: Database, owner_id: str, promo_id: str, changes: dict[str, Any]
) -> PromoCode:
    """Change the use limit, days or minimum spend. Fields left out of `changes` stay the same."""
    [result] = await db.batch([promos.select(owner_id=owner_id, promo_id=promo_id)])
    saved = _found(result)
    if not changes:
        return saved
    columns: dict[str, Param] = {
        name: changes[name] for name in ("max_uses", "min_spend_cents") if name in changes
    }
    if "starts_on" in changes or "ends_on" in changes:
        starts_on = changes.get("starts_on", saved.promo.starts_on)
        ends_on = changes.get("ends_on", saved.promo.ends_on)
        if starts_on and ends_on and ends_on < starts_on:
            raise AppError(ErrorCode.VALIDATION, "The last day is before the first day.")
        # Both days are saved, so two edits at once cannot leave a pair that was never checked.
        columns |= _day_columns(starts_on, ends_on)
    return await _update(db, owner_id, promo_id, columns)


async def deactivate_promo(db: Database, owner_id: str, promo_id: str) -> PromoCode:
    return await _update(db, owner_id, promo_id, {"active": 0})


async def _update(
    db: Database, owner_id: str, promo_id: str, columns: dict[str, Param]
) -> PromoCode:
    try:
        [result] = await db.batch(
            [promos.update(owner_id=owner_id, promo_id=promo_id, changes=columns)]
        )
    except ConstraintError as error:
        if promos.is_over_limit(error):
            message = "The use limit cannot be below the number of uses so far."
            raise AppError(ErrorCode.VALIDATION, message) from error
        raise
    return _found(result)


def _day_columns(starts_on: date | None, ends_on: date | None) -> dict[str, Param]:
    return {
        "starts_at": singapore_day_start(starts_on) if starts_on else None,
        "ends_at": singapore_day_end(ends_on) if ends_on else None,
    }


def _generate_code() -> str:
    return "".join(secrets.choice(CODE_CHARACTERS) for _ in range(CODE_LENGTH))


def _found(result: Result) -> PromoCode:
    if not result.rows:
        raise AppError(ErrorCode.NOT_FOUND, "This promo code was not found.")
    return promos.to_promo_code(result.rows[0])
