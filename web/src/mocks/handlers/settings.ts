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

// Set mock-stripe in sessionStorage to a connection status or error to test failed changes.
const stripeMock = () => sessionStorage.getItem("mock-stripe");

function currentPaymentSettings(): Schemas["PaymentSettingsOut"] {
  if (sessionStorage.getItem("mock-paynow") === "unavailable") {
    return { stripe_status: "not_connected", paynow: null };
  }
  const status = stripeMock() === "error" ? "incomplete" : stripeMock();
  if (status === "not_connected" || status === "incomplete" || status === "under_review") {
    return { ...paymentSettings, stripe_status: status };
  }
  return paymentSettings;
}

export const settingsHandlers = [
  http.get("/api/settings", ({ response }) => response(200).json(settings)),
  http.patch("/api/settings", async ({ request, response }) =>
    response(200).json({ ...settings, ...(await request.json()) }),
  ),
  http.get("/api/settings/payments", ({ response }) =>
    response(200).json(currentPaymentSettings()),
  ),
  http.put("/api/settings/paynow", async ({ request, response }) => {
    const { type, value, ...body } = await request.json();
    const display_name = body.display_name.trim();
    if (!/^[ -~]{1,25}$/.test(display_name)) {
      return response(422).json({
        error: { code: "VALIDATION", message: "Check the display name." },
      });
    }
    const preview_qr_data = "Mock QR: do not pay";
    return response(200).json({
      ...currentPaymentSettings(),
      paynow: { type, value, display_name, preview_qr_data },
    });
  }),
  http.post("/api/stripe/connect", ({ response }) =>
    stripeMock() === "error"
      ? response(502).json({
          error: { code: "STRIPE_ERROR", message: "Stripe is not responding." },
        })
      : response(200).json({ url: `${window.location.origin}/settings/payments` }),
  ),
  http.delete("/api/stripe/connect", ({ response }) =>
    stripeMock() === "error"
      ? response(409).json({
          error: { code: "PAYMENTS_PENDING", message: "A Stripe payment is still open." },
        })
      : response(200).json({ ...currentPaymentSettings(), stripe_status: "not_connected" }),
  ),
];
