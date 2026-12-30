import logging
from uuid import uuid4

from app.db import items
from app.db.database import Database, Param, Result
from app.db.images import ImageFiles, ImageStorageError
from app.domain.errors import ErrorCode
from app.domain.item import MAX_ACTIVE_ITEMS, MAX_ITEMS, Item, is_jpeg
from app.domain.owner import Owner
from app.errors import AppError
from app.services.daily_limits import count_today, owner_key, refuse_over_limit

logger = logging.getLogger(__name__)

MAX_UPLOADS_PER_DAY = 50
DEMO_ITEMS_PER_DAY = MAX_ACTIVE_ITEMS


async def list_items(db: Database, owner_id: str) -> list[Item]:
    return await items.list_all(db, owner_id=owner_id)


async def create_item(
    db: Database, owner: Owner, *, name: str, sku: str | None, price_cents: int
) -> Item:
    item_id = str(uuid4())
    writes = [
        items.insert(
            item_id=item_id, owner_id=owner.id, name=name, sku=sku, price_cents=price_cents
        )
    ]
    if owner.is_demo:
        saved = items.select(owner_id=owner.id, item_id=item_id)
        writes.append(count_today("demo-items", DEMO_ITEMS_PER_DAY, only_if=saved))
    with refuse_over_limit(
        "The demo shop has reached its limit of new items for today. Try again tomorrow."
    ):
        created, *_ = await db.batch(writes)
    if not created.rows:
        if await items.count_all(db, owner_id=owner.id) >= MAX_ITEMS:
            message = (
                f"A shop can have at most {MAX_ITEMS} items, including hidden ones. "
                "Edit a hidden item instead."
            )
            raise AppError(ErrorCode.LIMIT_REACHED, message)
        raise too_many_items()
    return found(created)


async def get_item(db: Database, owner_id: str, item_id: str) -> Item:
    [result] = await db.batch([items.select(owner_id=owner_id, item_id=item_id)])
    return found(result)


async def update_item(db: Database, owner_id: str, item_id: str, changes: dict[str, Param]) -> Item:
    if not changes:
        return await get_item(db, owner_id, item_id)
    before, after = await db.batch(
        [
            items.select(owner_id=owner_id, item_id=item_id),
            items.update(owner_id=owner_id, item_id=item_id, changes=changes),
        ]
    )
    if before.rows and not after.rows:
        raise too_many_items()
    return found(after)


async def replace_image(
    db: Database, images: ImageFiles, owner_id: str, item_id: str, image: bytes
) -> Item:
    if not is_jpeg(image):
        raise AppError(ErrorCode.IMAGE_INVALID, "The photo must be a JPEG.")
    await get_item(db, owner_id, item_id)
    limit_key = await owner_key(db, "image-uploads", owner_id)
    with refuse_over_limit("The shop has reached its limit of photos for today."):
        await db.batch([count_today(limit_key, MAX_UPLOADS_PER_DAY)])

    image_id = str(uuid4())
    try:
        await images.save(owner_id=owner_id, image_id=image_id, image=image)
    except ImageStorageError as error:
        raise image_failed("save", image_id, error) from error
    try:
        item, old_image_id = await set_image(db, owner_id, item_id, image_id)
    except Exception:
        # The change may have been saved despite the error, so deleting the file is not safe.
        logger.error("Item image %s may be unused: the item was not updated", image_id)
        raise

    if old_image_id:
        try:
            await images.delete(owner_id=owner_id, image_id=old_image_id)
        except ImageStorageError as error:
            image_failed("delete", old_image_id, error)
    return item


async def remove_image(db: Database, images: ImageFiles, owner_id: str, item_id: str) -> Item:
    item, old_image_id = await set_image(db, owner_id, item_id, None)
    if old_image_id:
        try:
            await images.delete(owner_id=owner_id, image_id=old_image_id)
        except ImageStorageError as error:
            raise image_failed("delete", old_image_id, error) from error
    return item


async def read_image(images: ImageFiles, owner_id: str, image_id: str) -> bytes:
    try:
        image = await images.read(owner_id=owner_id, image_id=image_id)
    except ImageStorageError as error:
        raise image_failed("read", image_id, error) from error
    if image is None:
        raise AppError(ErrorCode.NOT_FOUND, "This photo was not found.")
    return image


async def set_image(
    db: Database, owner_id: str, item_id: str, image_id: str | None
) -> tuple[Item, str | None]:
    """Return the updated item and the image it had, read in one batch so no file is missed."""
    before, after = await db.batch(
        [
            items.select(owner_id=owner_id, item_id=item_id),
            items.update(owner_id=owner_id, item_id=item_id, changes={"image_id": image_id}),
        ]
    )
    return found(after), found(before).image_id


def found(result: Result) -> Item:
    if not result.rows:
        raise AppError(ErrorCode.NOT_FOUND, "This item was not found.")
    return items.to_item(result.rows[0])


def too_many_items() -> AppError:
    message = f"A shop can have at most {MAX_ACTIVE_ITEMS} items on sale. Hide one first."
    return AppError(ErrorCode.LIMIT_REACHED, message)


def image_failed(action: str, image_id: str, error: ImageStorageError) -> AppError:
    logger.error("Could not %s item image %s: %s", action, image_id, error)
    return AppError(ErrorCode.IMAGE_FAILED, "The photo storage is not working. Try again.")
