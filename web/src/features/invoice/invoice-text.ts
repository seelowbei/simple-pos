import type { Schemas } from "../../lib/api.ts";

export type Invoice = Schemas["InvoiceOut"];

export const demoMark = { label: "Demo:", text: "not a valid tax document" };

export const invoiceTitle = (invoice: Invoice) =>
  invoice.gst_registered ? "Simplified tax invoice" : "Invoice";

const paidBy: Record<Invoice["payment_method"], string> = {
  cash: "Paid by cash.",
  paynow_stripe: "Paid by PayNow.",
  paynow_manual: "Paid by PayNow.",
  none: "No payment needed.",
};

export const paymentNote = (invoice: Invoice) =>
  (invoice.gst_registered ? "Price payable includes GST. " : "") + paidBy[invoice.payment_method];

const dateFormat = new Intl.DateTimeFormat("en-SG", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: "Asia/Singapore",
});

export function formatDate(iso: string): string {
  const parts = dateFormat.formatToParts(new Date(iso));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  const time = `${part("hour")}:${part("minute")} ${part("dayPeriod")?.toLowerCase()}`;
  return `${part("day")} ${part("month")} ${part("year")}, ${time}`;
}

export type Amount = { label: string; cents: number };

export function discountRows({ totals }: Invoice): Amount[] {
  const rows: Amount[] = [];
  if (totals.discount_percent > 0) {
    rows.push({ label: `Discount ${totals.discount_percent}%`, cents: -totals.discount_cents });
  }
  if (totals.promo_code !== null) {
    rows.push({ label: `Promo ${totals.promo_code}`, cents: -totals.promo_cents });
  }
  return rows.length > 0 ? [{ label: "Subtotal", cents: totals.subtotal_cents }, ...rows] : [];
}

export function gstRow({ gst_registered, totals }: Invoice): Amount | null {
  if (!gst_registered) return null;
  const rate = totals.gst_rate_bp === null ? "" : ` ${totals.gst_rate_bp / 100}%`;
  return { label: `GST${rate}`, cents: totals.gst_cents };
}

export const refundRows = (invoice: Invoice) =>
  invoice.refunds.map((refund) => ({
    refund: { label: `Refund, ${formatDate(refund.created_at)}`, cents: -refund.amount_cents },
    gst: invoice.gst_registered ? { label: "GST in refund", cents: -refund.gst_cents } : null,
  }));
