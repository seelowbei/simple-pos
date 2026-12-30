import logging

from app.config import Settings
from app.db import owners
from app.db.database import Database
from app.domain.demo_shop import DEMO_SHOP
from app.domain.errors import DomainError
from app.domain.owner import Owner
from app.domain.paynow_qr import PayNowDetails, PayNowType, read_details
from app.errors import AppError, ErrorCode

logger = logging.getLogger(__name__)


async def get_details(db: Database, settings: Settings, owner: Owner) -> PayNowDetails | None:
    """Return where the shop's own QR sends money, or None if it is not set up.

    The demo shop's number is a setting, so it is never copied into the database.
    """
    if owner.is_demo:
        return _demo_details(settings)
    return await owners.get_paynow(db, owner.id)


async def save_details(
    db: Database, owner_id: str, paynow_type: PayNowType, value: str, name: str
) -> PayNowDetails:
    try:
        details = read_details(paynow_type, value, name)
    except DomainError as error:
        raise AppError(ErrorCode(error.code), error.message) from None
    await db.batch([owners.save_paynow(owner_id, details)])
    return details


def _demo_details(settings: Settings) -> PayNowDetails | None:
    if not (settings.demo_paynow_type and settings.demo_paynow_value):
        return None
    value = settings.demo_paynow_value.get_secret_value()
    try:
        return read_details(settings.demo_paynow_type, value, DEMO_SHOP.shop_name)
    except DomainError:
        logger.error("DEMO_PAYNOW_VALUE does not match DEMO_PAYNOW_TYPE")
        return None
