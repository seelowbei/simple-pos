from fastapi import APIRouter

from app.dependencies import CurrentMember, CurrentSettings, Db, StripeClient, UnlockedOwner
from app.domain.errors import ErrorCode
from app.domain.paynow_qr import PayNowDetails, preview_text
from app.routers.responses import MEMBER_READ, OWNER_WRITE, errors
from app.schemas.payment_settings import (
    PaymentSettingsOut,
    PayNowDetailsIn,
    PayNowDetailsOut,
)
from app.services import paynow, stripe_account

router = APIRouter(tags=["payment settings"])


def payment_settings_out(stripe_ready: bool, details: PayNowDetails | None) -> PaymentSettingsOut:
    return PaymentSettingsOut(
        stripe_ready=stripe_ready,
        paynow=PayNowDetailsOut(
            type=details.type,
            value=details.value,
            display_name=details.name,
            preview_qr_data=preview_text(details),
        )
        if details
        else None,
    )


@router.get("/settings/payments", responses=errors(*MEMBER_READ))
async def get_payment_settings(
    member: CurrentMember, db: Db, settings: CurrentSettings, stripe: StripeClient
) -> PaymentSettingsOut:
    stripe_ready = await stripe_account.is_ready(db, stripe, member.shop)
    return payment_settings_out(stripe_ready, await paynow.get_details(db, settings, member.shop))


@router.put(
    "/settings/paynow",
    responses=errors(*OWNER_WRITE, ErrorCode.DEMO_LOCKED, ErrorCode.VALIDATION),
)
async def save_paynow_details(
    body: PayNowDetailsIn, owner: UnlockedOwner, db: Db
) -> PaymentSettingsOut:
    details = await paynow.save_details(db, owner.id, body.type, body.value, body.display_name)
    return payment_settings_out(False, details)
