import asyncio
import logging

from app.db import shop_data
from app.db.database import ConstraintError, Database
from app.db.images import ImageFiles, ImageStorageError
from app.errors import AppError, ErrorCode

logger = logging.getLogger(__name__)


async def delete_account(db: Database, images: ImageFiles, owner_id: str) -> None:
    """Delete the shop for good. A photo file that cannot be deleted does not undo it."""
    try:
        results = await db.batch(shop_data.delete_account(owner_id))
    except ConstraintError as error:
        if not shop_data.has_live_attempt(error):
            raise
        message = "A Stripe payment is still open. Finish or cancel that order first."
        raise AppError(ErrorCode.PAYMENTS_PENDING, message) from None

    image_ids = [row["image_id"] for result in results for row in result.rows if row["image_id"]]
    await asyncio.gather(*(_delete_image(images, owner_id, image_id) for image_id in image_ids))


async def _delete_image(images: ImageFiles, owner_id: str, image_id: str) -> None:
    try:
        await images.delete(owner_id=owner_id, image_id=image_id)
    except ImageStorageError as error:
        logger.error("Could not delete image %s of a deleted shop: %s", image_id, error)
