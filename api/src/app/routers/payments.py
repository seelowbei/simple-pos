from fastapi import APIRouter

from app.dependencies import CurrentOwner, CurrentSettings, Db
from app.errors import ErrorCode, NotBuiltYet
from app.routers.order_out import order_out
from app.routers.responses import SESSION_WRITE, errors
from app.schemas.orders import OrderOut
from app.schemas.payments import CashPayment, PayNowQr, PayNowRequest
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
    order_id: str, body: CashPayment, owner: CurrentOwner, db: Db, settings: CurrentSettings
) -> OrderOut:
    paid = await payments.pay_cash(db, owner.id, order_id, body.received_cents)
    return order_out(settings, paid)


@router.post(
    "/orders/{order_id}/pay/paynow",
    responses=errors(
        *SESSION_WRITE,
        ErrorCode.NOT_FOUND,
        ErrorCode.ORDER_NOT_PENDING,
        ErrorCode.VALIDATION,
        ErrorCode.PAYNOW_UNAVAILABLE,
        ErrorCode.STRIPE_ERROR,
        ErrorCode.PAYMENT_UNCERTAIN,
    ),
)
async def pay_paynow(order_id: str, body: PayNowRequest) -> PayNowQr:
    raise NotBuiltYet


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
async def confirm_paynow(order_id: str) -> OrderOut:
    raise NotBuiltYet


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
async def check_payment(order_id: str) -> OrderOut:
    raise NotBuiltYet
