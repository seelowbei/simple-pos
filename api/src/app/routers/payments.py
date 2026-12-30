from fastapi import APIRouter

from app.dependencies import CurrentOwner, CurrentSettings, Db, StripeClient
from app.errors import ErrorCode
from app.routers.order_out import order_out
from app.routers.responses import SESSION_WRITE, errors
from app.schemas.orders import OrderOut
from app.schemas.payments import CashPayment, PayNowQr, PayNowRequest, StripeQr, SystemQr
from app.services import payments

router = APIRouter(tags=["payments"])


@router.post(
    "/orders/{order_id}/pay/cash",
    responses=errors(
        *SESSION_WRITE,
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
    owner: CurrentOwner,
    db: Db,
    settings: CurrentSettings,
    stripe: StripeClient,
) -> OrderOut:
    paid = await payments.pay_cash(db, stripe, owner.id, order_id, body.received_cents)
    return order_out(settings, paid)


@router.post(
    "/orders/{order_id}/pay/paynow",
    responses=errors(
        *SESSION_WRITE,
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
    owner: CurrentOwner,
    db: Db,
    settings: CurrentSettings,
    stripe: StripeClient,
) -> PayNowQr:
    pay = payments.pay_paynow_auto if body.method == "auto" else payments.pay_paynow_system
    qr = await pay(db, stripe, settings, owner, order_id)
    if isinstance(qr, payments.SystemQrCode):
        return SystemQr(
            method="system",
            amount_cents=qr.amount_cents,
            qr_data=qr.qr_data,
            reference=qr.reference,
        )
    return StripeQr(
        method="stripe",
        amount_cents=qr.amount_cents,
        qr_data=qr.qr_data,
        expires_at=qr.expires_at,
    )


@router.post(
    "/orders/{order_id}/pay/none",
    responses=errors(
        *SESSION_WRITE,
        ErrorCode.NOT_FOUND,
        ErrorCode.ORDER_NOT_PENDING,
        ErrorCode.PAYMENT_LIVE,
        ErrorCode.VALIDATION,
    ),
)
async def pay_none(
    order_id: str, owner: CurrentOwner, db: Db, settings: CurrentSettings
) -> OrderOut:
    return order_out(settings, await payments.pay_none(db, owner.id, order_id))


@router.post(
    "/orders/{order_id}/confirm-paynow",
    responses=errors(
        *SESSION_WRITE,
        ErrorCode.NOT_FOUND,
        ErrorCode.ORDER_NOT_PENDING,
        ErrorCode.PAYMENT_LIVE,
        ErrorCode.VALIDATION,
        ErrorCode.PAYNOW_UNAVAILABLE,
    ),
)
async def confirm_paynow(
    order_id: str, owner: CurrentOwner, db: Db, settings: CurrentSettings
) -> OrderOut:
    return order_out(settings, await payments.confirm_paynow(db, owner.id, order_id))


@router.post(
    "/orders/{order_id}/payment-check",
    responses=errors(
        *SESSION_WRITE,
        ErrorCode.NOT_FOUND,
        ErrorCode.VALIDATION,
        ErrorCode.STRIPE_ERROR,
        ErrorCode.PAYMENT_UNCERTAIN,
    ),
)
async def check_payment(
    order_id: str,
    owner: CurrentOwner,
    db: Db,
    settings: CurrentSettings,
    stripe: StripeClient,
) -> OrderOut:
    return order_out(settings, await payments.check_payment(db, stripe, owner.id, order_id))
