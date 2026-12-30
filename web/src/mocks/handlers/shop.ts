import type { Schemas } from "../../lib/api.ts";
import { http } from "../http.ts";

export const shop: Schemas["ShopOut"] = {
  id: "shop-1",
  shop_name: "Tiong Lane Cafe",
  role: "owner",
  is_demo: false,
  gst_registered: true,
  max_discount_percent: 20,
};

export const demoShop: Schemas["ShopOut"] = {
  ...shop,
  id: "demo",
  shop_name: "Demo shop",
  is_demo: true,
};

export const signedInTo = (shop: Schemas["ShopOut"]): Schemas["MeOut"] => ({
  email: shop.is_demo ? null : "owner@example.com",
  shop,
  shops: [{ id: shop.id, shop_name: shop.shop_name, role: shop.role }],
  invitations: [],
});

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
    return response(200).json(signedInTo(session === "demo" ? demoShop : shop));
  }),
  http.delete("/api/me", ({ response }) => {
    sessionStorage.removeItem(sessionKey);
    return response(204).empty();
  }),
  http.post("/api/auth/demo", ({ response }) => {
    sessionStorage.setItem(sessionKey, "demo");
    return response(200).json(signedInTo(demoShop));
  }),
  http.post("/api/auth/logout", ({ response }) => {
    sessionStorage.removeItem(sessionKey);
    return response(204).empty();
  }),
];
