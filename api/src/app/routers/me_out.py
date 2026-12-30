from dataclasses import asdict

from app.db.database import Database
from app.domain.user import User
from app.schemas.shop import MeOut, ReceivedInvitationOut, ShopMembershipOut, ShopOut
from app.services import received_invitations, shops


async def me_out(db: Database, user: User) -> MeOut:
    shop = user.shop
    return MeOut(
        email=user.email,
        shop=ShopOut(
            id=shop.id,
            shop_name=shop.shop_name,
            role=user.role,
            is_demo=shop.is_demo,
            gst_registered=shop.gst_registered,
            max_discount_percent=shop.max_discount_percent,
        )
        if shop and user.role
        else None,
        shops=[
            ShopMembershipOut(id=member.shop_id, shop_name=member.shop_name, role=member.role)
            for member in await shops.list_for_user(db, user)
        ],
        invitations=[
            ReceivedInvitationOut(**asdict(invitation))
            for invitation in await received_invitations.list_open(db, user)
        ],
    )
