from datetime import UTC, datetime

from fastapi import APIRouter

from app.dependencies import CurrentOwner, Db
from app.domain.errors import ErrorCode
from app.domain.pricing import promo_status
from app.domain.promo import PromoCode
from app.routers.responses import OWNER_READ, OWNER_WRITE, errors
from app.schemas.promos import PromoCreate, PromoOut, PromoUpdate
from app.services import promos

router = APIRouter(tags=["promos"])


def promo_out(saved: PromoCode) -> PromoOut:
    promo = saved.promo
    return PromoOut(
        id=saved.id,
        code=saved.code,
        type=promo.type,
        value=promo.value,
        max_uses=promo.max_uses,
        used_count=promo.used_count,
        starts_on=promo.starts_on,
        ends_on=promo.ends_on,
        min_spend_cents=promo.min_spend_cents,
        status=promo_status(promo, datetime.now(UTC)),
    )


@router.get("/promos", responses=errors(*OWNER_READ))
async def list_promos(owner: CurrentOwner, db: Db) -> list[PromoOut]:
    return [promo_out(saved) for saved in await promos.list_promos(db, owner.id)]


@router.post(
    "/promos",
    status_code=201,
    responses=errors(*OWNER_WRITE, ErrorCode.VALIDATION, ErrorCode.LIMIT_REACHED),
)
async def create_promo(body: PromoCreate, owner: CurrentOwner, db: Db) -> PromoOut:
    return promo_out(await promos.create_promo(db, owner, **body.model_dump()))


@router.patch(
    "/promos/{promo_id}",
    responses=errors(*OWNER_WRITE, ErrorCode.NOT_FOUND, ErrorCode.VALIDATION),
)
async def update_promo(promo_id: str, body: PromoUpdate, owner: CurrentOwner, db: Db) -> PromoOut:
    changes = body.model_dump(exclude_unset=True)
    return promo_out(await promos.update_promo(db, owner.id, promo_id, changes))


@router.delete(
    "/promos/{promo_id}",
    responses=errors(*OWNER_WRITE, ErrorCode.NOT_FOUND, ErrorCode.VALIDATION),
)
async def deactivate_promo(promo_id: str, owner: CurrentOwner, db: Db) -> PromoOut:
    return promo_out(await promos.deactivate_promo(db, owner.id, promo_id))
