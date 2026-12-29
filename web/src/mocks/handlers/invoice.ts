import type { Schemas } from "../../lib/api.ts";
import { http } from "../http.ts";
import { orders } from "./orders.ts";
import { settings } from "./settings.ts";

const order = orders[0];

export const invoice: Schemas["InvoiceOut"] = {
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

export const invoiceHandlers = [
  http.get("/api/public/invoice", ({ response }) => response(200).json(invoice)),
  http.post("/api/public/invoice/email", ({ response }) => response(200).json({ emails_left: 2 })),
];
