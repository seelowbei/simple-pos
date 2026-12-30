from app.config import Settings
from app.domain.order import (
    Order,
    PaymentWarning,
    SavedRefund,
    format_invoice_no,
    format_order_no,
)
from app.domain.times import from_utc_text
from app.domain.user import Member
from app.schemas.common import Totals
from app.schemas.orders import InvoiceLink, OrderLineOut, OrderOut, StripePaymentOut
from app.schemas.orders import PaymentWarning as PaymentWarningOut
from app.schemas.refunds import RefundLineOut, RefundOut
from app.services import invoices


def order_out(settings: Settings, member: Member, order: Order) -> OrderOut:
    invoice, attempt = order.invoice, order.stripe_attempt
    return OrderOut(
        id=order.id,
        order_no=format_order_no(order.order_no),
        status=order.status,
        payment_method=order.payment_method,
        lines=[
            OrderLineOut(
                id=line.id,
                item_id=line.item_id,
                name=line.name,
                unit_price_cents=line.unit_price_cents,
                qty=line.qty,
                amount_cents=line.unit_price_cents * line.qty,
                net_cents=line.net_cents,
                refunded_qty=line.refunded_qty,
            )
            for line in order.lines
        ],
        totals=Totals(
            subtotal_cents=order.subtotal_cents,
            discount_percent=order.discount_percent,
            discount_cents=order.discount_cents,
            promo_code=order.promo_code,
            promo_cents=order.promo_cents,
            total_cents=order.total_cents,
            gst_rate_bp=order.gst_rate_bp,
            gst_cents=order.gst_cents,
        ),
        refunded_cents=order.refunded_cents,
        refunded_gst_cents=order.refunded_gst_cents,
        cash_received_cents=order.cash_received_cents,
        change_cents=order.change_cents,
        created_at=from_utc_text(order.created_at),
        paid_at=from_utc_text(order.paid_at) if order.paid_at else None,
        sold_by=order.sold_by if member.role == "owner" else None,
        invoice=InvoiceLink(
            invoice_no=format_invoice_no(invoice.invoice_no),
            issued_at=from_utc_text(invoice.issued_at),
            url=invoices.link(settings, invoice.token),
        )
        if invoice
        else None,
        refunds=[refund_out(refund) for refund in order.refunds],
        stripe_payment=StripePaymentOut(
            status=attempt.status, expires_at=from_utc_text(attempt.expires_at)
        )
        if attempt
        else None,
        payment_warnings=[warning_out(warning) for warning in order.payment_warnings],
    )


def refund_out(refund: SavedRefund) -> RefundOut:
    return RefundOut(
        id=refund.id,
        refund_no=refund.refund_no,
        lines=[
            RefundLineOut(
                line_id=line.order_line_id,
                name=line.name,
                qty=line.qty,
                amount_cents=line.amount_cents,
            )
            for line in refund.lines
        ],
        amount_cents=refund.amount_cents,
        gst_cents=refund.gst_cents,
        reason=refund.reason,
        created_at=from_utc_text(refund.created_at),
    )


def warning_out(warning: PaymentWarning) -> PaymentWarningOut:
    return PaymentWarningOut(
        order_id=warning.order_id,
        order_no=format_order_no(warning.order_no),
        order_status=warning.order_status,
        amount_cents=warning.amount_cents,
        reason=warning.reason,
    )
