import type { Schemas } from "../../lib/api.ts";
import { http } from "../http.ts";
import { shop } from "./shop.ts";

export const settings: Schemas["SettingsOut"] = {
  shop_name: shop.shop_name,
  shop_address: "1 Example Lane, Singapore 000001",
  gst_registered: shop.gst_registered,
  gst_reg_no: "M0-0000000-0",
  gst_rate_bp: 900,
  max_discount_percent: shop.max_discount_percent,
};

export const paymentSettings: Schemas["PaymentSettingsOut"] = {
  stripe_status: "ready",
  paynow: {
    type: "uen",
    value: "00000000X",
    display_name: "TIONG LANE CAFE",
    preview_qr_data: "Mock QR: do not pay",
  },
};

export const settingsHandlers = [
  http.get("/api/settings", ({ response }) => response(200).json(settings)),
  http.patch("/api/settings", async ({ request, response }) =>
    response(200).json({ ...settings, ...(await request.json()) }),
  ),
  http.get("/api/settings/payments", ({ response }) => response(200).json(paymentSettings)),
  http.put("/api/settings/paynow", async ({ request, response }) => {
    const { type, value, display_name } = await request.json();
    const preview_qr_data = "Mock QR: do not pay";
    return response(200).json({
      ...paymentSettings,
      paynow: { type, value, display_name, preview_qr_data },
    });
  }),
  http.post("/api/stripe/connect", ({ response }) =>
    response(200).json({ url: `${window.location.origin}/settings/payments` }),
  ),
  http.delete("/api/stripe/connect", ({ response }) =>
    response(200).json({ ...paymentSettings, stripe_status: "not_connected" }),
  ),
];
