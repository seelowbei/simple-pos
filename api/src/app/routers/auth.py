import logging

from fastapi import APIRouter, Request, Response
from fastapi.responses import RedirectResponse

from app.clients.google import GoogleError
from app.config import Settings
from app.cookies import (
    GOOGLE_LOGIN,
    SESSION,
    clear_cookie,
    read_cookie,
    set_google_login_cookie,
    set_session_cookie,
)
from app.db.database import Database
from app.dependencies import (
    ClientIp,
    CurrentSettings,
    CurrentUser,
    Db,
    GoogleClient,
    Images,
    MailjetClient,
    SessionId,
    UnlockedUser,
    get_current_user,
)
from app.domain.user import User
from app.errors import ErrorCode
from app.routers.responses import PERSON_READ, PERSON_WRITE, errors
from app.schemas.shop import AccountDelete, DemoStart, MeOut, ShopMembershipOut, ShopOut
from app.services import accounts, demo, sessions, shops
from app.services import google_login as google_logins

logger = logging.getLogger(__name__)

router = APIRouter(tags=["auth"])


def redirect(url: str) -> RedirectResponse:
    headers = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"}
    return RedirectResponse(url, status_code=302, headers=headers)


async def me_out(db: Database, user: User) -> MeOut:
    shop = user.shop
    return MeOut(
        email=user.email,
        shop=ShopOut(
            id=shop.id,
            shop_name=shop.shop_name,
            role=user.role,
            is_demo=shop.is_demo,
            gst_registered=shop.gst_registered,
            max_discount_percent=shop.max_discount_percent,
        )
        if shop
        else None,
        shops=[
            ShopMembershipOut(id=member.shop_id, shop_name=member.shop_name, role=member.role)
            for member in await shops.list_for_user(db, user)
        ],
    )


def login_failed(settings: Settings, error: GoogleError) -> RedirectResponse:
    logger.warning("Google login failed: %s", error)
    return redirect(f"{settings.app_origin}/login?error=google")


@router.get("/auth/google/login", status_code=302, response_class=RedirectResponse)
async def google_login(settings: CurrentSettings, google: GoogleClient) -> RedirectResponse:
    try:
        url, attempt = google_logins.start_login(google)
    except GoogleError as error:
        return login_failed(settings, error)
    response = redirect(url)
    set_google_login_cookie(response, settings, attempt)
    return response


@router.get(
    "/auth/google/callback",
    status_code=302,
    response_class=RedirectResponse,
    responses=errors(ErrorCode.VALIDATION),
)
async def google_callback(
    request: Request,
    settings: CurrentSettings,
    db: Db,
    google: GoogleClient,
    mailjet: MailjetClient,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
) -> RedirectResponse:
    attempt = google_logins.LoginAttempt.from_cookie(
        read_cookie(request, settings, GOOGLE_LOGIN) or ""
    )
    try:
        session = await google_logins.finish_login(
            db, settings, google, mailjet, attempt, state, code
        )
    except GoogleError as failure:
        response = login_failed(settings, failure)
    else:
        response = redirect(f"{settings.app_origin}/")
        set_session_cookie(response, settings, session)
    clear_cookie(response, settings, GOOGLE_LOGIN)
    return response


@router.post("/auth/demo", responses=errors(ErrorCode.VALIDATION, ErrorCode.LIMIT_REACHED))
async def start_demo(
    response: Response,
    settings: CurrentSettings,
    db: Db,
    client_ip: ClientIp,
    body: DemoStart | None = None,
) -> MeOut:
    role = body.role if body else "owner"
    session = await demo.start_session(db, settings, client_ip, role)
    me = await me_out(db, await get_current_user(session.id, db))
    set_session_cookie(response, settings, session)
    return me


@router.post("/auth/logout", status_code=204, responses=errors(*PERSON_WRITE))
async def logout(
    response: Response,
    settings: CurrentSettings,
    db: Db,
    _: CurrentUser,
    session_id: SessionId,
) -> None:
    await sessions.end_session(db, session_id)
    clear_cookie(response, settings, SESSION)


@router.get("/me", responses=errors(*PERSON_READ))
async def get_me(user: CurrentUser, db: Db) -> MeOut:
    return await me_out(db, user)


@router.delete(
    "/me",
    status_code=204,
    responses=errors(
        *PERSON_WRITE, ErrorCode.DEMO_LOCKED, ErrorCode.PAYMENTS_PENDING, ErrorCode.VALIDATION
    ),
)
async def delete_account(
    body: AccountDelete,
    response: Response,
    settings: CurrentSettings,
    db: Db,
    images: Images,
    user: UnlockedUser,
) -> None:
    await accounts.delete_account(db, images, user.id)
    clear_cookie(response, settings, SESSION)
