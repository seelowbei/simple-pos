from fastapi import APIRouter

from app.dependencies import CurrentOwner, CurrentSettings, Db, StripeClient, UnlockedOwner
from app.domain.paynow_qr import PayNowDetails, preview_text
from app.domain.stripe import StripeLink
from app.errors import ErrorCode
from app.routers.responses import SESSION_READ, SESSION_WRITE, errors
from app.schemas.payment_settings import (
    PaymentSettingsOut,
    PayNowDetailsIn,
    PayNowDetailsOut,
    StripeOnboardingOut,
)
from app.services import paynow, stripe_connect

router = APIRouter(tags=["payment settings"])


def payment_settings_out(link: StripeLink, details: PayNowDetails | None) -> PaymentSettingsOut:
    return PaymentSettingsOut(
        stripe_status=link.status,
        paynow=PayNowDetailsOut(
            type=details.type,
            value=details.value,
            display_name=details.name,
            preview_qr_data=preview_text(details),
        )
        if details
        else None,
    )


@router.get("/settings/payments", responses=errors(*SESSION_READ))
async def get_payment_settings(
    owner: CurrentOwner, db: Db, settings: CurrentSettings, stripe: StripeClient
) -> PaymentSettingsOut:
    link = await stripe_connect.get_link(db, stripe, owner.id)
    return payment_settings_out(link, await paynow.get_details(db, settings, owner))


@router.put(
    "/settings/paynow",
    responses=errors(*SESSION_WRITE, ErrorCode.DEMO_LOCKED, ErrorCode.VALIDATION),
)
async def save_paynow_details(
    body: PayNowDetailsIn, owner: UnlockedOwner, db: Db
) -> PaymentSettingsOut:
    details = await paynow.save_details(db, owner.id, body.type, body.value, body.display_name)
    return payment_settings_out(await stripe_connect.get_saved_link(db, owner.id), details)


@router.post(
    "/stripe/connect",
    responses=errors(*SESSION_WRITE, ErrorCode.DEMO_LOCKED, ErrorCode.STRIPE_ERROR),
)
async def connect_stripe(owner: UnlockedOwner, db: Db, stripe: StripeClient) -> StripeOnboardingOut:
    return StripeOnboardingOut(url=await stripe_connect.connect(db, stripe, owner.id))


@router.delete(
    "/stripe/connect",
    responses=errors(*SESSION_WRITE, ErrorCode.DEMO_LOCKED, ErrorCode.PAYMENTS_PENDING),
)
async def disconnect_stripe(
    owner: UnlockedOwner, db: Db, settings: CurrentSettings
) -> PaymentSettingsOut:
    link = await stripe_connect.disconnect(db, owner.id)
    return payment_settings_out(link, await paynow.get_details(db, settings, owner))
