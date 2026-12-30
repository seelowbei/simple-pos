from fastapi import APIRouter, Request, Response
from fastapi.responses import RedirectResponse

from app import hosting_test
from app.dependencies import CurrentSettings
from app.errors import ErrorCode, NotBuiltYet
from app.routers.responses import SESSION_READ, SESSION_WRITE, errors
from app.schemas.shop import ShopOut

router = APIRouter(tags=["auth"])


@router.get("/auth/google/login", status_code=302, response_class=RedirectResponse)
async def google_login() -> RedirectResponse:
    raise NotBuiltYet


@router.get(
    "/auth/google/callback",
    status_code=302,
    response_class=RedirectResponse,
    responses=errors(ErrorCode.VALIDATION),
)
async def google_callback(
    request: Request,
    settings: CurrentSettings,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
) -> Response:
    if hosting_test.is_on(settings):
        return await hosting_test.finish_google(request, settings, code, state)
    raise NotBuiltYet


@router.post("/auth/demo", responses=errors(ErrorCode.LIMIT_REACHED))
async def start_demo() -> ShopOut:
    raise NotBuiltYet


@router.post("/auth/logout", status_code=204, responses=errors(*SESSION_WRITE))
async def logout() -> None:
    raise NotBuiltYet


@router.get("/me", responses=errors(*SESSION_READ))
async def get_me() -> ShopOut:
    raise NotBuiltYet
