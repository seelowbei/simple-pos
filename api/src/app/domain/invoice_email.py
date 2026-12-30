from dataclasses import dataclass
from decimal import Decimal
from html import escape

from app.domain.invoice import PublicInvoice
from app.domain.money import format_cents
from app.domain.order import PaymentMethod, format_invoice_no
from app.domain.times import SINGAPORE, from_utc_text

DEMO_MARK = "Demo: not a valid tax document"

PAID_BY: dict[PaymentMethod, str] = {
    "cash": "Paid by cash.",
    "paynow_stripe": "Paid by PayNow.",
    "paynow_manual": "Paid by PayNow.",
    "none": "No payment needed.",
}

type Row = tuple[str, str]


@dataclass(frozen=True, slots=True)
class InvoiceEmail:
    sender_name: str
    subject: str
    text: str
    html: str


def write_invoice_email(invoice: PublicInvoice, url: str) -> InvoiceEmail:
    shop = _one_line(invoice.shop_name)
    number = format_invoice_no(invoice.invoice_no)
    heading = [
        shop,
        *([_one_line(invoice.shop_address)] if invoice.shop_address else []),
        *([f"GST reg. no. {invoice.gst_reg_no}"] if invoice.gst_registered else []),
    ]
    title = "Simplified tax invoice" if invoice.gst_registered else "Invoice"
    details = [f"{title} {number}", _format_time(invoice.issued_at)]
    items = [
        (
            f"{_one_line(line.name)}, {line.qty} × {format_cents(line.unit_price_cents)}",
            format_cents(line.unit_price_cents * line.qty),
        )
        for line in invoice.lines
    ]
    amounts = _amounts(invoice)
    note = PAID_BY[invoice.payment_method]
    if invoice.gst_registered:
        note = f"Price payable includes GST. {note}"
    refunds = _refunds(invoice)
    return InvoiceEmail(
        sender_name=f"{shop} via Simple POS",
        subject=f"Invoice {number}",
        text=_text(heading, details, items, amounts, note, refunds, url),
        html=_html(heading, details, items, amounts, note, refunds, url),
    )


def _amounts(invoice: PublicInvoice) -> list[Row]:
    discounts = []
    if invoice.discount_percent:
        label = f"Discount {invoice.discount_percent}%"
        discounts.append((label, f"-{format_cents(invoice.discount_cents)}"))
    if invoice.promo_code is not None:
        label = f"Promo {invoice.promo_code}"
        discounts.append((label, f"-{format_cents(invoice.promo_cents)}"))
    rows = [("Subtotal", format_cents(invoice.subtotal_cents)), *discounts] if discounts else []
    rows.append(("Total", format_cents(invoice.total_cents)))
    if invoice.gst_registered:
        rate = "" if invoice.gst_rate_bp is None else f" {Decimal(invoice.gst_rate_bp) / 100}%"
        rows.append((f"GST{rate}", format_cents(invoice.gst_cents)))
    return rows


def _refunds(invoice: PublicInvoice) -> list[Row]:
    rows = []
    for refund in invoice.refunds:
        label = f"Refund, {_format_time(refund.created_at)}"
        rows.append((label, f"-{format_cents(refund.amount_cents)}"))
        if invoice.gst_registered:
            rows.append(("GST in refund", f"-{format_cents(refund.gst_cents)}"))
    return rows


def _text(
    heading: list[str],
    details: list[str],
    items: list[Row],
    amounts: list[Row],
    note: str,
    refunds: list[Row],
    url: str,
) -> str:
    def table(rows: list[Row]) -> str:
        return "\n".join(f"{label}: {value}" for label, value in rows)

    blocks = [
        DEMO_MARK,
        "\n".join(heading),
        "\n".join(details),
        table(items),
        table(amounts),
        note,
        table(refunds),
        f"View this invoice:\n{url}",
    ]
    return "\n\n".join(block for block in blocks if block) + "\n"


def _html(
    heading: list[str],
    details: list[str],
    items: list[Row],
    amounts: list[Row],
    note: str,
    refunds: list[Row],
    url: str,
) -> str:
    def lines(values: list[str]) -> str:
        return "<br>".join(escape(value) for value in values)

    def table(rows: list[Row]) -> str:
        if not rows:
            return ""
        cells = "".join(
            f'<tr><td style="padding:4px 16px 4px 0">{escape(label)}</td>'
            f'<td align="right" style="padding:4px 0;white-space:nowrap">{escape(value)}</td></tr>'
            for label, value in rows
        )
        return (
            '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" '
            f'style="margin:16px 0;border-top:1px solid #d6d6d6">{cells}</table>'
        )

    shop, *shop_details = heading
    return (
        '<!doctype html><html lang="en"><head><meta charset="utf-8"></head>'
        '<body style="margin:0;padding:24px;font-family:Arial,sans-serif;font-size:15px;'
        'line-height:1.5;color:#111111;background:#ffffff">'
        '<div style="max-width:480px;margin:0 auto">'
        f"<p><strong>{escape(DEMO_MARK)}</strong></p>"
        f'<h1 style="margin:0;font-size:22px">{escape(shop)}</h1>'
        f"<p>{lines(shop_details)}</p>"
        f"<p>{lines(details)}</p>"
        f"{table(items)}{table(amounts)}"
        f"<p>{escape(note)}</p>"
        f"{table(refunds)}"
        f'<p><a href="{escape(url)}" style="color:#111111">View this invoice</a></p>'
        "</div></body></html>"
    )


def _one_line(text: str) -> str:
    return " ".join(text.split())


def _format_time(utc: str) -> str:
    moment = from_utc_text(utc).astimezone(SINGAPORE)
    hour = moment.hour % 12 or 12
    half = "am" if moment.hour < 12 else "pm"
    return f"{moment.day} {moment:%b %Y}, {hour}:{moment:%M} {half}"
