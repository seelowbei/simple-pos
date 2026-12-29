from fastapi import APIRouter

from app.errors import ErrorCode, NotBuiltYet
from app.routers.responses import SESSION_READ, SESSION_WRITE, errors
from app.schemas.settings import SettingsOut, SettingsUpdate

router = APIRouter(tags=["settings"])


@router.get("/settings", responses=errors(*SESSION_READ))
async def get_shop_settings() -> SettingsOut:
    raise NotBuiltYet


@router.patch(
    "/settings", responses=errors(*SESSION_WRITE, ErrorCode.DEMO_LOCKED, ErrorCode.VALIDATION)
)
async def update_shop_settings(body: SettingsUpdate) -> SettingsOut:
    raise NotBuiltYet
