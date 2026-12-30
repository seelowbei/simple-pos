from fastapi import APIRouter

from app.dependencies import CurrentOwner, Db, StripeClient, UnlockedOwner
from app.domain.stripe import StripeLink
from app.errors import ErrorCode, NotBuiltYet
from app.routers.responses import SESSION_READ, SESSION_WRITE, errors
from app.schemas.payment_settings import PaymentSettingsOut, PayNowDetailsIn, StripeOnboardingOut
from app.services import stripe_connect

router = APIRouter(tags=["payment settings"])


def payment_settings_out(link: StripeLink) -> PaymentSettingsOut:
    return PaymentSettingsOut(stripe_status=link.status, paynow=None)


@router.get("/settings/payments", responses=errors(*SESSION_READ))
async def get_payment_settings(
    owner: CurrentOwner, db: Db, stripe: StripeClient
) -> PaymentSettingsOut:
    return payment_settings_out(await stripe_connect.get_link(db, stripe, owner.id))


@router.put(
    "/settings/paynow",
    responses=errors(*SESSION_WRITE, ErrorCode.DEMO_LOCKED, ErrorCode.VALIDATION),
)
async def save_paynow_details(body: PayNowDetailsIn) -> PaymentSettingsOut:
    raise NotBuiltYet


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
async def disconnect_stripe(owner: UnlockedOwner, db: Db) -> PaymentSettingsOut:
    return payment_settings_out(await stripe_connect.disconnect(db, owner.id))
