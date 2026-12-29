from typing import Annotated

from fastapi import APIRouter, Query

from app.errors import ErrorCode, NotBuiltYet
from app.routers.responses import SESSION_READ, SESSION_WRITE, errors
from app.schemas.common import IdempotencyKey
from app.schemas.orders import CartIn, OrderFilters, OrderOut, OrderPage, QuoteOut

router = APIRouter(tags=["orders"])


@router.post("/cart/quote", responses=errors(*SESSION_WRITE, ErrorCode.VALIDATION))
async def quote_cart(body: CartIn) -> QuoteOut:
    raise NotBuiltYet


@router.post(
    "/orders",
    status_code=201,
    responses=errors(
        *SESSION_WRITE,
        ErrorCode.IDEMPOTENCY_CONFLICT,
        ErrorCode.VALIDATION,
        ErrorCode.SHOP_SETUP_REQUIRED,
        ErrorCode.ITEM_UNAVAILABLE,
        ErrorCode.DISCOUNT_TOO_HIGH,
        ErrorCode.ORDER_TOO_LARGE,
        ErrorCode.PROMO_INVALID,
        ErrorCode.PROMO_USED_UP,
        ErrorCode.LIMIT_REACHED,
    ),
)
async def create_order(body: CartIn, idempotency_key: IdempotencyKey) -> OrderOut:
    raise NotBuiltYet


@router.get("/orders", responses=errors(*SESSION_READ, ErrorCode.VALIDATION))
async def list_orders(filters: Annotated[OrderFilters, Query()]) -> OrderPage:
    raise NotBuiltYet


@router.get(
    "/orders/{order_id}", responses=errors(*SESSION_READ, ErrorCode.NOT_FOUND, ErrorCode.VALIDATION)
)
async def get_order(order_id: str) -> OrderOut:
    raise NotBuiltYet


@router.post(
    "/orders/{order_id}/cancel",
    responses=errors(
        *SESSION_WRITE,
        ErrorCode.NOT_FOUND,
        ErrorCode.ORDER_NOT_PENDING,
        ErrorCode.VALIDATION,
        ErrorCode.PAYMENT_UNCERTAIN,
    ),
)
async def cancel_order(order_id: str) -> OrderOut:
    raise NotBuiltYet
