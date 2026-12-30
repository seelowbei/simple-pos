from dataclasses import asdict

from fastapi import APIRouter

from app.dependencies import CurrentOwner, Db, UnlockedOwner
from app.errors import ErrorCode
from app.routers.responses import SESSION_READ, SESSION_WRITE, errors
from app.schemas.settings import SettingsOut, SettingsUpdate
from app.services import shop_settings

router = APIRouter(tags=["settings"])


@router.get("/settings", responses=errors(*SESSION_READ))
async def get_shop_settings(owner: CurrentOwner, db: Db) -> SettingsOut:
    return SettingsOut(**asdict(await shop_settings.get_settings(db, owner)))


@router.patch(
    "/settings", responses=errors(*SESSION_WRITE, ErrorCode.DEMO_LOCKED, ErrorCode.VALIDATION)
)
async def update_shop_settings(body: SettingsUpdate, owner: UnlockedOwner, db: Db) -> SettingsOut:
    changes = body.model_dump(exclude_unset=True)
    return SettingsOut(**asdict(await shop_settings.update_settings(db, owner, changes)))
