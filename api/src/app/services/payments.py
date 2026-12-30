import secrets
from datetime import UTC, datetime
from uuid import uuid4

from app.db import order_status
from app.db.database import Database
from app.domain.order import Order, PaymentMethod
from app.domain.times import utc_text
from app.errors import AppError, ErrorCode
from app.services.orders import get, not_unpaid, save

INVOICE_TOKEN_BYTES = 20


async def pay_cash(db: Database, owner_id: str, order_id: str, received_cents: int) -> Order:
    order = await get(db, owner_id, order_id)
    change_cents = received_cents - order.total_cents
    if order.status == "pending" and change_cents < 0:
        raise AppError(ErrorCode.CASH_TOO_LOW, "The cash received is less than the total.")
    return await mark_paid(
        db,
        owner_id,
        order_id,
        "cash",
        cash_received_cents=received_cents,
        change_cents=change_cents,
    )


async def pay_none(db: Database, owner_id: str, order_id: str) -> Order:
    order = await get(db, owner_id, order_id)
    if order.status == "pending" and order.total_cents > 0:
        raise AppError(ErrorCode.VALIDATION, "This order has an amount to pay.")
    return await mark_paid(db, owner_id, order_id, "none")


async def mark_paid(
    db: Database,
    owner_id: str,
    order_id: str,
    payment_method: PaymentMethod,
    *,
    cash_received_cents: int | None = None,
    change_cents: int | None = None,
    attempt_id: str | None = None,
) -> Order:
    """Pay an order by any method and create its one invoice.

    A repeat with the same method returns the saved order and invoice unchanged. For Stripe, pass
    the attempt being paid; any other live attempt refuses the payment.
    """
    writes = order_status.mark_paid(
        owner_id=owner_id,
        order_id=order_id,
        payment_method=payment_method,
        invoice_id=str(uuid4()),
        invoice_token=secrets.token_urlsafe(INVOICE_TOKEN_BYTES),
        paid_at=utc_text(datetime.now(UTC)),
        cash_received_cents=cash_received_cents,
        change_cents=change_cents,
        attempt_id=attempt_id,
    )
    order = await save(db, owner_id, order_id, writes)
    if order.status != "paid" or order.payment_method != payment_method:
        raise not_unpaid(order)
    return order
