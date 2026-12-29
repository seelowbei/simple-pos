from fastapi import APIRouter

from app.errors import ErrorCode, NotBuiltYet
from app.routers.responses import SESSION_READ, SESSION_WRITE, errors
from app.schemas.payment_settings import PaymentSettingsOut, PayNowDetailsIn, StripeOnboardingOut

router = APIRouter(tags=["payment settings"])


@router.get("/settings/payments", responses=errors(*SESSION_READ))
async def get_payment_settings() -> PaymentSettingsOut:
    raise NotBuiltYet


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
async def connect_stripe() -> StripeOnboardingOut:
    raise NotBuiltYet


@router.delete(
    "/stripe/connect",
    responses=errors(*SESSION_WRITE, ErrorCode.DEMO_LOCKED, ErrorCode.PAYMENTS_PENDING),
)
async def disconnect_stripe() -> PaymentSettingsOut:
    raise NotBuiltYet
