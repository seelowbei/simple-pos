from fastapi import APIRouter

from app.errors import ErrorCode, NotBuiltYet
from app.routers.responses import SESSION_READ, SESSION_WRITE, errors
from app.schemas.promos import PromoCreate, PromoOut, PromoUpdate

router = APIRouter(tags=["promos"])


@router.get("/promos", responses=errors(*SESSION_READ))
async def list_promos() -> list[PromoOut]:
    raise NotBuiltYet


@router.post("/promos", status_code=201, responses=errors(*SESSION_WRITE, ErrorCode.VALIDATION))
async def create_promo(body: PromoCreate) -> PromoOut:
    raise NotBuiltYet


@router.patch(
    "/promos/{promo_id}",
    responses=errors(*SESSION_WRITE, ErrorCode.NOT_FOUND, ErrorCode.VALIDATION),
)
async def update_promo(promo_id: str, body: PromoUpdate) -> PromoOut:
    raise NotBuiltYet


@router.delete(
    "/promos/{promo_id}",
    responses=errors(*SESSION_WRITE, ErrorCode.NOT_FOUND, ErrorCode.VALIDATION),
)
async def deactivate_promo(promo_id: str) -> PromoOut:
    raise NotBuiltYet
