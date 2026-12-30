from fastapi import APIRouter, Request, Response

from app.dependencies import CurrentMember, CurrentOwner, Db, Images, UnlockedOwner
from app.domain.errors import ErrorCode
from app.domain.item import MAX_IMAGE_BYTES, Item, image_url
from app.domain.owner import Owner
from app.errors import AppError
from app.routers.responses import MEMBER_READ, OWNER_WRITE, errors
from app.schemas.common import RecordId
from app.schemas.items import ItemCreate, ItemOut, ItemUpdate
from app.services import items

router = APIRouter(tags=["items"])


JPEG = {"schema": {"type": "string", "format": "binary"}}
JPEG_BODY = {"requestBody": {"required": True, "content": {"image/jpeg": JPEG}}}
IMAGE_HEADERS = {
    "Cache-Control": "private, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
}


def item_out(owner: Owner, item: Item) -> ItemOut:
    return ItemOut(
        id=item.id,
        name=item.name,
        sku=item.sku,
        price_cents=item.price_cents,
        image_url=image_url(item.image_id, is_demo=owner.is_demo),
        active=item.active,
    )


async def read_image_body(request: Request) -> bytes:
    """Read the image, but stop as soon as it is known to be too large."""
    content_type = request.headers.get("content-type", "").partition(";")[0]
    if content_type.strip().lower() != "image/jpeg":
        raise AppError(ErrorCode.IMAGE_INVALID, "The photo must be a JPEG.")
    too_large = AppError(ErrorCode.IMAGE_INVALID, "The photo must be at most 100 KB.")
    declared = request.headers.get("content-length", "")
    if declared.isdecimal() and int(declared) > MAX_IMAGE_BYTES:
        raise too_large
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_IMAGE_BYTES:
            raise too_large
    return bytes(body)


@router.get("/items", responses=errors(*MEMBER_READ))
async def list_items(member: CurrentMember, db: Db) -> list[ItemOut]:
    return [item_out(member.shop, item) for item in await items.list_items(db, member.shop.id)]


@router.post(
    "/items",
    status_code=201,
    responses=errors(*OWNER_WRITE, ErrorCode.VALIDATION, ErrorCode.LIMIT_REACHED),
)
async def create_item(body: ItemCreate, owner: CurrentOwner, db: Db) -> ItemOut:
    return item_out(owner, await items.create_item(db, owner.id, **body.model_dump()))


@router.patch(
    "/items/{item_id}",
    responses=errors(
        *OWNER_WRITE, ErrorCode.NOT_FOUND, ErrorCode.VALIDATION, ErrorCode.LIMIT_REACHED
    ),
)
async def update_item(item_id: str, body: ItemUpdate, owner: CurrentOwner, db: Db) -> ItemOut:
    changes = body.model_dump(exclude_unset=True)
    return item_out(owner, await items.update_item(db, owner.id, item_id, changes))


@router.delete(
    "/items/{item_id}", responses=errors(*OWNER_WRITE, ErrorCode.NOT_FOUND, ErrorCode.VALIDATION)
)
async def hide_item(item_id: str, owner: CurrentOwner, db: Db) -> ItemOut:
    return item_out(owner, await items.update_item(db, owner.id, item_id, {"active": False}))


@router.put(
    "/items/{item_id}/image",
    openapi_extra=JPEG_BODY,
    responses=errors(
        *OWNER_WRITE,
        ErrorCode.DEMO_LOCKED,
        ErrorCode.NOT_FOUND,
        ErrorCode.VALIDATION,
        ErrorCode.IMAGE_INVALID,
        ErrorCode.LIMIT_REACHED,
        ErrorCode.IMAGE_FAILED,
    ),
)
async def upload_item_image(
    item_id: str, request: Request, owner: UnlockedOwner, db: Db, images: Images
) -> ItemOut:
    image = await read_image_body(request)
    return item_out(owner, await items.replace_image(db, images, owner.id, item_id, image))


@router.delete(
    "/items/{item_id}/image",
    responses=errors(
        *OWNER_WRITE,
        ErrorCode.DEMO_LOCKED,
        ErrorCode.NOT_FOUND,
        ErrorCode.VALIDATION,
        ErrorCode.IMAGE_FAILED,
    ),
)
async def remove_item_image(item_id: str, owner: UnlockedOwner, db: Db, images: Images) -> ItemOut:
    return item_out(owner, await items.remove_image(db, images, owner.id, item_id))


@router.get(
    "/images/{image_id}",
    response_class=Response,
    responses={200: {"content": {"image/jpeg": JPEG}}}
    | errors(*MEMBER_READ, ErrorCode.NOT_FOUND, ErrorCode.VALIDATION, ErrorCode.IMAGE_FAILED),
)
async def get_image(image_id: RecordId, member: CurrentMember, images: Images) -> Response:
    image = await items.read_image(images, member.shop.id, image_id)
    return Response(image, media_type="image/jpeg", headers=IMAGE_HEADERS)
