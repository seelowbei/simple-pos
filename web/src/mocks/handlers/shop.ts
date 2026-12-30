import type { Schemas } from "../../lib/api.ts";
import { http } from "../http.ts";

export const shop: Schemas["ShopOut"] = {
  shop_name: "Tiong Lane Cafe",
  is_demo: false,
  gst_registered: true,
  max_discount_percent: 20,
};

export const demoShop: Schemas["ShopOut"] = { ...shop, shop_name: "Demo shop", is_demo: true };

/** "demo" after "Try the demo". Set it to "signed-out" by hand to see an ended session. */
const sessionKey = "mock-session";

export const shopHandlers = [
  http.get("/api/health", ({ response }) =>
    response(200).json({ status: "ok", environment: "local" }),
  ),
  http.get("/api/me", ({ response }) => {
    const session = sessionStorage.getItem(sessionKey);
    if (session === "signed-out") {
      return response(401).json({ error: { code: "NOT_SIGNED_IN", message: "Sign in first." } });
    }
    return response(200).json(session === "demo" ? demoShop : shop);
  }),
  http.delete("/api/me", ({ response }) => {
    sessionStorage.removeItem(sessionKey);
    return response(204).empty();
  }),
  http.post("/api/auth/demo", ({ response }) => {
    sessionStorage.setItem(sessionKey, "demo");
    return response(200).json(demoShop);
  }),
  http.post("/api/auth/logout", ({ response }) => {
    sessionStorage.removeItem(sessionKey);
    return response(204).empty();
  }),
];
