from app.db import memberships
from app.db.database import Database
from app.domain.user import Membership, User


async def list_for_user(db: Database, user: User) -> list[Membership]:
    if user.id is not None:
        return await memberships.list_for_user(db, user.id)
    if user.shop is None or user.role is None:
        return []
    return [Membership(shop_id=user.shop.id, shop_name=user.shop.shop_name, role=user.role)]
