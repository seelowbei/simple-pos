from fastapi import APIRouter

from app.dependencies import CurrentSettings
from app.schemas.health import HealthOut

router = APIRouter(tags=["health"])


@router.get("/health")
async def get_health(settings: CurrentSettings) -> HealthOut:
    return HealthOut(status="ok", environment=settings.environment)
