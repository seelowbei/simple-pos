from typing import Annotated

from fastapi import Depends, Request, Security
from fastapi.security import APIKeyCookie

from app.clients.google import Google
from app.clients.mailjet import Mailjet
from app.clients.stripe import Stripe
from app.config import Settings
from app.cookies import SESSION, read_cookie
from app.db.database import Database
from app.db.images import ImageFiles
from app.domain.errors import ErrorCode
from app.domain.owner import Owner
from app.domain.user import Account, Member, User
from app.errors import AppError
from app.services import sessions

READ_METHODS = ("GET", "HEAD", "OPTIONS")

# Only marks the routes in the API docs. `read_cookie` reads it, because its name differs locally.
session_cookie = APIKeyCookie(
    name="__Host-session",
    scheme_name="Session",
    description="Set by signing in with Google or starting the demo. Locally it is `session`.",
    auto_error=False,
)


async def get_settings(request: Request) -> Settings:
    return Settings.from_env(request.scope.get("env"))


async def get_db(request: Request) -> Database:
    return Database(request.scope["env"].DB)


async def get_images(request: Request) -> ImageFiles:
    return ImageFiles(request.scope["env"].IMAGES)


CurrentSettings = Annotated[Settings, Depends(get_settings)]
Db = Annotated[Database, Depends(get_db)]
Images = Annotated[ImageFiles, Depends(get_images)]


async def get_google(settings: CurrentSettings) -> Google:
    return Google(settings)


async def get_mailjet(settings: CurrentSettings) -> Mailjet:
    return Mailjet(settings)


async def get_stripe(settings: CurrentSettings) -> Stripe:
    return Stripe(settings)


async def get_client_ip(request: Request) -> str | None:
    return request.headers.get("cf-connecting-ip")


async def check_origin(request: Request, settings: CurrentSettings) -> None:
    """Refuse a request that changes data unless it comes from the app's own pages."""
    if request.method not in READ_METHODS and request.headers.get("origin") != settings.app_origin:
        raise AppError(ErrorCode.BAD_ORIGIN, "This request did not come from the app.")


async def get_session_id(
    request: Request,
    settings: CurrentSettings,
    _origin: Annotated[None, Depends(check_origin)],
    _cookie: Annotated[str | None, Security(session_cookie)],
) -> str:
    session_id = read_cookie(request, settings, SESSION)
    if not session_id:
        raise AppError(ErrorCode.NOT_SIGNED_IN, "Sign in to continue.")
    return session_id


GoogleClient = Annotated[Google, Depends(get_google)]
MailjetClient = Annotated[Mailjet, Depends(get_mailjet)]
StripeClient = Annotated[Stripe, Depends(get_stripe)]
ClientIp = Annotated[str | None, Depends(get_client_ip)]
SessionId = Annotated[str, Depends(get_session_id)]


async def get_current_user(session_id: SessionId, db: Db) -> User:
    user = await sessions.find_user(db, session_id)
    if user is None:
        raise AppError(ErrorCode.NOT_SIGNED_IN, "Sign in to continue.")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


async def get_unlocked_user(user: CurrentUser) -> Account:
    if user.id is None or user.email is None:
        raise AppError(ErrorCode.DEMO_LOCKED, "This cannot be changed in the demo shop.")
    return Account(id=user.id, email=user.email)


UnlockedUser = Annotated[Account, Depends(get_unlocked_user)]


async def get_current_member(user: CurrentUser) -> Member:
    if user.shop is None or user.role is None:
        raise AppError(ErrorCode.NO_SHOP, "You do not have access to this shop.")
    return Member(user_id=user.id, role=user.role, shop=user.shop)


CurrentMember = Annotated[Member, Depends(get_current_member)]


async def get_current_owner(member: CurrentMember) -> Owner:
    if member.role != "owner":
        raise AppError(ErrorCode.OWNER_ONLY, "Only the shop owner can do this.")
    return member.shop


CurrentOwner = Annotated[Owner, Depends(get_current_owner)]


async def get_unlocked_owner(owner: CurrentOwner) -> Owner:
    if owner.is_demo:
        raise AppError(ErrorCode.DEMO_LOCKED, "This cannot be changed in the demo shop.")
    return owner


UnlockedOwner = Annotated[Owner, Depends(get_unlocked_owner)]
