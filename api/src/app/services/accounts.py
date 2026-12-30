import asyncio
import logging

from app.db import memberships, shop_data, users
from app.db.database import ConstraintError, Database
from app.db.images import ImageFiles, ImageStorageError
from app.domain.errors import ErrorCode
from app.errors import AppError

logger = logging.getLogger(__name__)


async def delete_account(db: Database, images: ImageFiles, user_id: str) -> None:
    """Delete the user and their own shop for good. A photo that stays is only logged."""
    shop_id = await memberships.find_owned_shop(db, user_id)
    shop = shop_data.delete_shop(shop_id) if shop_id else []
    try:
        results = await db.batch([*shop, users.delete(user_id)])
    except ConstraintError as error:
        if not shop_data.has_live_attempt(error):
            raise
        message = "A Stripe payment is still open. Finish or cancel that order first."
        raise AppError(ErrorCode.PAYMENTS_PENDING, message) from None

    if shop_id is None:
        return
    image_ids = [row["image_id"] for result in results for row in result.rows if row["image_id"]]
    await asyncio.gather(*(_delete_image(images, shop_id, image_id) for image_id in image_ids))


async def _delete_image(images: ImageFiles, owner_id: str, image_id: str) -> None:
    try:
        await images.delete(owner_id=owner_id, image_id=image_id)
    except ImageStorageError as error:
        logger.error("Could not delete image %s of a deleted shop: %s", image_id, error)
