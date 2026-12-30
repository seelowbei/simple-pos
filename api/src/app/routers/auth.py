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
from app.dependencies import (
    ClientIp,
    CurrentOwner,
    CurrentSettings,
    Db,
    GoogleClient,
    Images,
    MailjetClient,
    SessionId,
    UnlockedOwner,
    get_current_owner,
)
from app.domain.owner import Owner
from app.errors import ErrorCode
from app.routers.responses import SESSION_READ, SESSION_WRITE, errors
from app.schemas.shop import AccountDelete, ShopOut
from app.services import accounts, demo, sessions
from app.services import google_login as google_logins

logger = logging.getLogger(__name__)

router = APIRouter(tags=["auth"])


def redirect(url: str) -> RedirectResponse:
    headers = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"}
    return RedirectResponse(url, status_code=302, headers=headers)


def shop_out(owner: Owner) -> ShopOut:
    return ShopOut(
        shop_name=owner.shop_name,
        is_demo=owner.is_demo,
        gst_registered=owner.gst_registered,
        max_discount_percent=owner.max_discount_percent,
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


@router.post("/auth/demo", responses=errors(ErrorCode.LIMIT_REACHED))
async def start_demo(
    response: Response, settings: CurrentSettings, db: Db, client_ip: ClientIp
) -> ShopOut:
    session = await demo.start_session(db, settings, client_ip)
    shop = shop_out(await get_current_owner(session.id, db))
    set_session_cookie(response, settings, session)
    return shop


@router.post("/auth/logout", status_code=204, responses=errors(*SESSION_WRITE))
async def logout(
    response: Response,
    settings: CurrentSettings,
    db: Db,
    owner: CurrentOwner,
    session_id: SessionId,
) -> None:
    await sessions.end_session(db, owner.id, session_id)
    clear_cookie(response, settings, SESSION)


@router.get("/me", responses=errors(*SESSION_READ))
async def get_me(owner: CurrentOwner) -> ShopOut:
    return shop_out(owner)


@router.delete(
    "/me",
    status_code=204,
    responses=errors(
        *SESSION_WRITE, ErrorCode.DEMO_LOCKED, ErrorCode.PAYMENTS_PENDING, ErrorCode.VALIDATION
    ),
)
async def delete_account(
    body: AccountDelete,
    response: Response,
    settings: CurrentSettings,
    db: Db,
    images: Images,
    owner: UnlockedOwner,
) -> None:
    await accounts.delete_account(db, images, owner.id)
    clear_cookie(response, settings, SESSION)
