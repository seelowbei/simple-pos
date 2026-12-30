from fastapi import APIRouter

from app.dependencies import CurrentMember, CurrentSettings, Db, StripeClient
from app.domain.errors import ErrorCode
from app.domain.times import from_utc_text
from app.routers.order_out import order_out
from app.routers.responses import MEMBER_WRITE, errors
from app.schemas.orders import OrderOut
from app.schemas.payments import CashPayment, PayNowQr, PayNowRequest, StripeQr, SystemQr
from app.services import payments

router = APIRouter(tags=["payments"])


@router.post(
    "/orders/{order_id}/pay/cash",
    responses=errors(
        *MEMBER_WRITE,
        ErrorCode.NOT_FOUND,
        ErrorCode.ORDER_NOT_PENDING,
        ErrorCode.PAYMENT_LIVE,
        ErrorCode.VALIDATION,
        ErrorCode.CASH_TOO_LOW,
        ErrorCode.PAYMENT_UNCERTAIN,
    ),
)
async def pay_cash(
    order_id: str,
    body: CashPayment,
    member: CurrentMember,
    db: Db,
    settings: CurrentSettings,
    stripe: StripeClient,
) -> OrderOut:
    paid = await payments.pay_cash(db, stripe, member.shop.id, order_id, body.received_cents)
    return order_out(settings, member, paid)


@router.post(
    "/orders/{order_id}/pay/paynow",
    responses=errors(
        *MEMBER_WRITE,
        ErrorCode.NOT_FOUND,
        ErrorCode.ORDER_NOT_PENDING,
        ErrorCode.PAYMENT_LIVE,
        ErrorCode.VALIDATION,
        ErrorCode.PAYNOW_UNAVAILABLE,
        ErrorCode.STRIPE_ERROR,
        ErrorCode.PAYMENT_UNCERTAIN,
    ),
)
async def pay_paynow(
    order_id: str,
    body: PayNowRequest,
    member: CurrentMember,
    db: Db,
    settings: CurrentSettings,
    stripe: StripeClient,
) -> PayNowQr:
    if body.method == "system":
        own = await payments.pay_paynow_system(db, stripe, settings, member.shop, order_id)
        return SystemQr(
            method="system",
            amount_cents=own.amount_cents,
            qr_data=own.qr_data,
            reference=own.reference,
        )
    qr = await payments.pay_paynow_stripe(db, stripe, member.shop, order_id)
    return StripeQr(
        method="stripe",
        amount_cents=qr.amount_cents,
        qr_data=qr.qr_data,
        expires_at=from_utc_text(qr.expires_at),
    )


@router.post(
    "/orders/{order_id}/pay/none",
    responses=errors(
        *MEMBER_WRITE,
        ErrorCode.NOT_FOUND,
        ErrorCode.ORDER_NOT_PENDING,
        ErrorCode.PAYMENT_LIVE,
        ErrorCode.VALIDATION,
    ),
)
async def pay_none(
    order_id: str, member: CurrentMember, db: Db, settings: CurrentSettings
) -> OrderOut:
    return order_out(settings, member, await payments.pay_none(db, member.shop.id, order_id))


@router.post(
    "/orders/{order_id}/confirm-paynow",
    responses=errors(
        *MEMBER_WRITE,
        ErrorCode.NOT_FOUND,
        ErrorCode.ORDER_NOT_PENDING,
        ErrorCode.PAYMENT_LIVE,
        ErrorCode.VALIDATION,
        ErrorCode.PAYNOW_UNAVAILABLE,
    ),
)
async def confirm_paynow(
    order_id: str, member: CurrentMember, db: Db, settings: CurrentSettings
) -> OrderOut:
    return order_out(settings, member, await payments.confirm_paynow(db, member.shop.id, order_id))


@router.post(
    "/orders/{order_id}/payment-check",
    responses=errors(
        *MEMBER_WRITE,
        ErrorCode.NOT_FOUND,
        ErrorCode.VALIDATION,
        ErrorCode.STRIPE_ERROR,
        ErrorCode.PAYMENT_UNCERTAIN,
    ),
)
async def check_payment(
    order_id: str,
    member: CurrentMember,
    db: Db,
    settings: CurrentSettings,
    stripe: StripeClient,
) -> OrderOut:
    return order_out(
        settings, member, await payments.check_payment(db, stripe, member.shop.id, order_id)
    )
