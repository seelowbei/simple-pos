import type { Schemas } from "../../lib/api.ts";
import { http } from "../http.ts";

export const report: Schemas["SalesReport"] = {
  gross_sales_cents: 9900,
  discounts_cents: 2190,
  refunds_cents: 171,
  net_sales_cents: 7539,
  by_day: [
    { day: "2026-12-27", net_sales_cents: 2570 },
    { day: "2026-12-28", net_sales_cents: 0 },
    { day: "2026-12-29", net_sales_cents: 4969 },
  ],
  by_item: [
    { item_id: "item-curry-puff", name: "Curry puff", qty: 17, net_sales_cents: 2913 },
    { item_id: "item-kaya-toast", name: "Kaya toast set", qty: 6, net_sales_cents: 2244 },
    { item_id: "item-kopi-o", name: "Kopi O", qty: 12, net_sales_cents: 1494 },
    { item_id: "item-teh-tarik", name: "Teh tarik", qty: 6, net_sales_cents: 888 },
  ],
  by_payment_method: [
    { method: "cash", total_cents: 5140 },
    { method: "paynow_stripe", total_cents: 2570 },
  ],
  by_promo_code: [{ code: "WELCOME2", order_count: 6, discount_cents: 1200 }],
  gst: { sales_cents: 636, refunds_cents: 14, net_cents: 622 },
  cash: { sales_cents: 5140, refunds_cents: 171, net_cents: 4969 },
};

export const reportHandlers = [
  http.get("/api/reports/sales", ({ response }) => response(200).json(report)),
];
