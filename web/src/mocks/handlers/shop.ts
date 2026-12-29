import type { Schemas } from "../../lib/api.ts";
import { http } from "../http.ts";

export const shop: Schemas["ShopOut"] = {
  shop_name: "Tiong Lane Cafe",
  is_demo: false,
  gst_registered: true,
  max_discount_percent: 20,
};

export const shopHandlers = [
  http.get("/api/me", ({ response }) => response(200).json(shop)),
  http.post("/api/auth/demo", ({ response }) =>
    response(200).json({ ...shop, shop_name: "Demo shop", is_demo: true }),
  ),
  http.post("/api/auth/logout", ({ response }) => response(204).empty()),
];
