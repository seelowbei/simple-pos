from fastapi import APIRouter

from app.dependencies import (
    CurrentSettings,
    Db,
    MailjetClient,
    SessionId,
    UnlockedUser,
    get_current_user,
)
from app.domain.errors import ErrorCode
from app.routers.me_out import me_out
from app.routers.responses import PERSON_WRITE, errors
from app.schemas.shop import MeOut, ShopSwitch
from app.services import received_invitations, shops

router = APIRouter(tags=["shops"])

ME_WRITE = (*PERSON_WRITE, ErrorCode.DEMO_LOCKED, ErrorCode.VALIDATION)


@router.post(
    "/me/invitations/{invitation_id}/accept",
    responses=errors(*ME_WRITE, ErrorCode.NOT_FOUND),
)
async def accept_invitation(
    invitation_id: str, user: UnlockedUser, session_id: SessionId, db: Db
) -> MeOut:
    await received_invitations.accept(db, user, session_id, invitation_id)
    return await me_out(db, await get_current_user(session_id, db))


@router.post(
    "/me/invitations/{invitation_id}/decline",
    responses=errors(*ME_WRITE, ErrorCode.NOT_FOUND),
)
async def decline_invitation(
    invitation_id: str, user: UnlockedUser, session_id: SessionId, db: Db
) -> MeOut:
    await received_invitations.decline(db, user, invitation_id)
    return await me_out(db, await get_current_user(session_id, db))


@router.put("/me/shop", responses=errors(*ME_WRITE, ErrorCode.NOT_FOUND))
async def switch_shop(body: ShopSwitch, _: UnlockedUser, session_id: SessionId, db: Db) -> MeOut:
    await shops.switch(db, session_id, body.shop_id)
    return await me_out(db, await get_current_user(session_id, db))


@router.delete("/me/shops/{shop_id}", responses=errors(*ME_WRITE, ErrorCode.NOT_FOUND))
async def leave_shop(shop_id: str, user: UnlockedUser, session_id: SessionId, db: Db) -> MeOut:
    await shops.leave(db, user, shop_id)
    return await me_out(db, await get_current_user(session_id, db))


@router.post("/me/shops", status_code=201, responses=errors(*ME_WRITE))
async def create_own_shop(
    user: UnlockedUser,
    session_id: SessionId,
    settings: CurrentSettings,
    db: Db,
    mailjet: MailjetClient,
) -> MeOut:
    await shops.create_own(db, settings, mailjet, user, session_id)
    return await me_out(db, await get_current_user(session_id, db))
