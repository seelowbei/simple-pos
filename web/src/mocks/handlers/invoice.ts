import type { Schemas } from "../../lib/api.ts";
import { http, notFound } from "../http.ts";
import { orders } from "./orders.ts";
import { settings } from "./settings.ts";

type Invoice = Schemas["InvoiceOut"];

const order = orders[0];

export const invoice: Invoice = {
  invoice_no: "INV-001048",
  issued_at: "2026-12-29T08:12:00Z",
  is_demo_shop: false,
  shop_name: settings.shop_name,
  shop_address: settings.shop_address,
  gst_registered: settings.gst_registered,
  gst_reg_no: settings.gst_reg_no,
  lines: order.lines.map(({ name, unit_price_cents, qty, amount_cents }) => ({
    name,
    unit_price_cents,
    qty,
    amount_cents,
  })),
  totals: order.totals,
  payment_method: "cash",
  refunds: [],
  emails_left: 3,
};

const noDiscount = { discount_percent: 0, discount_cents: 0, promo_code: null, promo_cents: 0 };

const longLines = Array.from({ length: 48 }, (_, index) => ({
  name:
    index % 5 === 0
      ? `Family sharing platter ${index + 1} with satay, otah, cucumber, onions and extra peanut sauce`
      : `Sample item ${index + 1}`,
  unit_price_cents: 100,
  qty: 2,
  amount_cents: 200,
}));

/** Open `/invoice#mock-refunded` for one of these. Any other token opens the plain invoice. */
export const invoices: Record<string, Invoice> = {
  "mock-refunded": {
    ...invoice,
    refunds: [
      { created_at: "2026-12-29T08:30:00Z", amount_cents: 171, gst_cents: 14 },
      { created_at: "2026-12-30T02:05:00Z", amount_cents: 249, gst_cents: 21 },
    ],
  },
  "mock-no-gst": {
    ...invoice,
    shop_address: null,
    gst_registered: false,
    gst_reg_no: null,
    totals: {
      ...invoice.totals,
      ...noDiscount,
      total_cents: invoice.totals.subtotal_cents,
      gst_rate_bp: null,
      gst_cents: 0,
    },
    payment_method: "paynow_manual",
  },
  "mock-demo-shop": { ...invoice, shop_name: "Demo shop", is_demo_shop: true, emails_left: 0 },
  "mock-no-emails-left": { ...invoice, emails_left: 0 },
  "mock-long": {
    ...invoice,
    shop_name: "好味道 Kopitiam",
    lines: [
      { name: "海南鸡饭 Chicken rice", unit_price_cents: 550, qty: 2, amount_cents: 1100 },
      { name: "தேநீர்", unit_price_cents: 190, qty: 1, amount_cents: 190 },
      ...longLines,
    ],
    totals: {
      ...invoice.totals,
      ...noDiscount,
      subtotal_cents: 10890,
      total_cents: 10890,
      gst_cents: 899,
    },
  },
};

const unknownToken = "mock-unknown";

export const invoiceHandlers = [
  http.get("/api/public/invoice", ({ request, response }) => {
    const token = request.headers.get("X-Invoice-Token") ?? "";
    if (token === unknownToken) return response(404).json(notFound);
    return response(200).json(invoices[token] ?? invoice);
  }),
  http.post("/api/public/invoice/email", ({ response }) => response(200).json({ emails_left: 2 })),
];
