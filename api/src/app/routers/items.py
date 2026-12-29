from fastapi import APIRouter, Request, Response

from app.errors import ErrorCode, NotBuiltYet
from app.routers.responses import SESSION_READ, SESSION_WRITE, errors
from app.schemas.items import ItemCreate, ItemOut, ItemUpdate

router = APIRouter(tags=["items"])


JPEG = {"schema": {"type": "string", "format": "binary"}}
JPEG_BODY = {"requestBody": {"required": True, "content": {"image/jpeg": JPEG}}}


@router.get("/items", responses=errors(*SESSION_READ))
async def list_items() -> list[ItemOut]:
    raise NotBuiltYet


@router.post("/items", status_code=201, responses=errors(*SESSION_WRITE, ErrorCode.VALIDATION))
async def create_item(body: ItemCreate) -> ItemOut:
    raise NotBuiltYet


@router.patch(
    "/items/{item_id}", responses=errors(*SESSION_WRITE, ErrorCode.NOT_FOUND, ErrorCode.VALIDATION)
)
async def update_item(item_id: str, body: ItemUpdate) -> ItemOut:
    raise NotBuiltYet


@router.delete(
    "/items/{item_id}", responses=errors(*SESSION_WRITE, ErrorCode.NOT_FOUND, ErrorCode.VALIDATION)
)
async def hide_item(item_id: str) -> ItemOut:
    raise NotBuiltYet


@router.put(
    "/items/{item_id}/image",
    openapi_extra=JPEG_BODY,
    responses=errors(
        *SESSION_WRITE,
        ErrorCode.DEMO_LOCKED,
        ErrorCode.NOT_FOUND,
        ErrorCode.VALIDATION,
        ErrorCode.IMAGE_INVALID,
        ErrorCode.LIMIT_REACHED,
        ErrorCode.IMAGE_FAILED,
    ),
)
async def upload_item_image(item_id: str, request: Request) -> ItemOut:
    raise NotBuiltYet


@router.delete(
    "/items/{item_id}/image",
    responses=errors(
        *SESSION_WRITE,
        ErrorCode.DEMO_LOCKED,
        ErrorCode.NOT_FOUND,
        ErrorCode.VALIDATION,
        ErrorCode.IMAGE_FAILED,
    ),
)
async def remove_item_image(item_id: str) -> ItemOut:
    raise NotBuiltYet


@router.get(
    "/images/{image_id}",
    response_class=Response,
    responses={200: {"content": {"image/jpeg": JPEG}}}
    | errors(*SESSION_READ, ErrorCode.NOT_FOUND, ErrorCode.VALIDATION, ErrorCode.IMAGE_FAILED),
)
async def get_image(image_id: str) -> Response:
    raise NotBuiltYet
