from dataclasses import replace
from typing import Any

from app.db import owners
from app.db.database import ConstraintError, Database
from app.domain.owner import Owner
from app.domain.shop_settings import ShopSettings, gst_problem
from app.errors import AppError, ErrorCode


async def get_settings(db: Database, owner: Owner) -> ShopSettings:
    return await owners.get_settings(db, owner.id)


async def update_settings(db: Database, owner: Owner, changes: dict[str, Any]) -> ShopSettings:
    if owner.is_demo:
        raise AppError(ErrorCode.DEMO_LOCKED, "The demo shop's settings can't be changed.")
    saved = await owners.get_settings(db, owner.id)
    if not changes:
        return saved
    if problem := gst_problem(replace(saved, **changes)):
        raise AppError(ErrorCode.VALIDATION, problem)
    try:
        [updated] = await db.batch([owners.update_settings(owner.id, changes)])
    except ConstraintError as error:
        if owners.is_gst_incomplete(error):
            message = "A GST-registered shop needs an address and a GST number."
            raise AppError(ErrorCode.VALIDATION, message) from error
        raise
    return owners.to_settings(updated.rows[0])
