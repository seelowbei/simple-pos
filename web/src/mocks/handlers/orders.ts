import type { Schemas } from "../../lib/api.ts";
import { http, notFound } from "../http.ts";
import { priceCart, splitTotal } from "../pricing.ts";

type Order = Schemas["OrderOut"];

const line = (
  item: string,
  name: string,
  unit_price_cents: number,
  qty: number,
  net_cents: number,
) => ({
  id: `line-${item}`,
  item_id: `item-${item}`,
  name,
  unit_price_cents,
  qty,
  amount_cents: unit_price_cents * qty,
  net_cents,
  refunded_qty: 0,
});

const pending: Order = {
  id: "order-1048",
  order_no: "ORD-001048",
  status: "pending",
  payment_method: null,
  lines: [
    line("kopi-o", "Kopi O", 160, 2, 249),
    line("teh-tarik", "Teh tarik", 190, 1, 148),
    line("kaya-toast", "Kaya toast set", 480, 1, 374),
    line("curry-puff", "Curry puff", 220, 3, 514),
  ],
  totals: {
    subtotal_cents: 1650,
    discount_percent: 10,
    discount_cents: 165,
    promo_code: "WELCOME2",
    promo_cents: 200,
    total_cents: 1285,
    gst_rate_bp: 900,
    gst_cents: 106,
  },
  refunded_cents: 0,
  refunded_gst_cents: 0,
  cash_received_cents: null,
  change_cents: null,
  created_at: "2026-12-29T08:10:00Z",
  paid_at: null,
  invoice: null,
  refunds: [],
  stripe_payment: null,
  payment_warnings: [],
};

const paid = (order: Order, payment_method: Order["payment_method"]): Order => ({
  ...order,
  status: "paid",
  payment_method,
  paid_at: "2026-12-29T08:12:00Z",
  invoice: {
    invoice_no: order.order_no.replace("ORD", "INV"),
    issued_at: "2026-12-29T08:12:00Z",
    url: `${window.location.origin}/invoice#mock-token`,
  },
});

const paidCash = (order: Order, received: number): Order => ({
  ...paid(order, "cash"),
  cash_received_cents: received,
  change_cents: received - order.totals.total_cents,
});

const refund: Schemas["RefundOut"] = {
  id: "refund-1",
  refund_no: 1,
  lines: [{ line_id: "line-curry-puff", name: "Curry puff", qty: 1, amount_cents: 171 }],
  amount_cents: 171,
  gst_cents: 14,
  reason: "Dropped",
  created_at: "2026-12-29T08:30:00Z",
};

const warning: Schemas["PaymentWarning"] = {
  order_id: "order-1045",
  order_no: "ORD-001045",
  order_status: "cancelled",
  amount_cents: 1285,
};

export const orders: Order[] = [
  pending,
  paidCash({ ...pending, id: "order-1047", order_no: "ORD-001047" }, 1500),
  {
    ...paid({ ...pending, id: "order-1046", order_no: "ORD-001046" }, "paynow_stripe"),
    lines: pending.lines.map((l) => (l.id === "line-curry-puff" ? { ...l, refunded_qty: 1 } : l)),
    refunded_cents: refund.amount_cents,
    refunded_gst_cents: refund.gst_cents,
    refunds: [refund],
    stripe_payment: { status: "succeeded", expires_at: "2026-12-29T09:10:00Z" },
  },
  {
    ...pending,
    id: warning.order_id,
    order_no: warning.order_no,
    status: "cancelled",
    stripe_payment: { status: "succeeded", expires_at: "2026-12-29T09:10:00Z" },
    payment_warnings: [warning],
  },
];

const summary = (order: Order): Schemas["OrderSummary"] => ({
  id: order.id,
  order_no: order.order_no,
  invoice_no: order.invoice?.invoice_no ?? null,
  status: order.status,
  payment_method: order.payment_method,
  total_cents: order.totals.total_cents,
  refunded_cents: order.refunded_cents,
  created_at: order.created_at,
  paid_at: order.paid_at,
});

/**
 * What PayNow does, set by hand in `sessionStorage["mock-paynow"]`: "system", "unavailable",
 * "stripe-error", "expired" (after 5 seconds), "waiting", "failed" or "uncertain". The last three
 * show after "Check payment".
 */
const paynowMock = () => sessionStorage.getItem("mock-paynow");

const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

const uncertain = {
  error: { code: "PAYMENT_UNCERTAIN", message: "Stripe has not confirmed this payment." },
} as const;

const find = (id: string) => orders.find((order) => order.id === id);

export const orderHandlers = [
  http.post("/api/cart/quote", async ({ request, response }) =>
    response(200).json(priceCart(await request.json())),
  ),
  http.post("/api/orders", async ({ request, response }) => {
    const { lines, totals, problems } = priceCart(await request.json());
    if (!totals) {
      const { code, message } = problems[0]!;
      return response(422).json({ error: { code, message } });
    }
    const net = splitTotal(
      totals.total_cents,
      lines.map((l) => l.amount_cents),
    );
    return response(201).json({
      ...pending,
      lines: lines.map((l, i) => ({
        ...l,
        id: `line-${i + 1}`,
        net_cents: net[i]!,
        refunded_qty: 0,
      })),
      totals,
    });
  }),
  http.get("/api/orders", ({ response }) =>
    response(200).json({
      orders: orders.map(summary),
      next_cursor: null,
      payment_warnings: [warning],
    }),
  ),
  http.get("/api/orders/{order_id}", ({ params, response }) => {
    const order = find(params.order_id);
    return order ? response(200).json(order) : response(404).json(notFound);
  }),
  http.post("/api/orders/{order_id}/cancel", ({ params, response }) => {
    const order = find(params.order_id);
    if (!order) return response(404).json(notFound);
    if (paynowMock() === "uncertain") return response(502).json(uncertain);
    return response(200).json({ ...order, status: "cancelled" });
  }),
  http.post("/api/orders/{order_id}/pay/cash", async ({ params, request, response }) => {
    const order = find(params.order_id);
    if (!order) return response(404).json(notFound);
    if (paynowMock() === "uncertain") return response(502).json(uncertain);
    const { received_cents } = await request.json();
    return response(200).json(paidCash(order, received_cents));
  }),
  http.post("/api/orders/{order_id}/pay/paynow", async ({ params, request, response }) => {
    const order = find(params.order_id);
    if (!order) return response(404).json(notFound);
    const { method } = await request.json();
    const mock = paynowMock();
    if (mock === "unavailable") {
      const message = "PayNow is not set up.";
      return response(422).json({ error: { code: "PAYNOW_UNAVAILABLE", message } });
    }
    if (mock === "stripe-error" && method === "auto") {
      const message = "Stripe did not answer.";
      return response(502).json({ error: { code: "STRIPE_ERROR", message } });
    }
    const qr = { amount_cents: order.totals.total_cents, qr_data: "Mock QR: do not pay" };
    return response(200).json(
      method === "system" || mock === "system"
        ? { ...qr, method: "system", reference: order.order_no }
        : {
            ...qr,
            method: "stripe",
            expires_at: inMinutes(mock === "expired" ? 5 / 60 : 60),
          },
    );
  }),
  http.post("/api/orders/{order_id}/pay/none", ({ params, response }) => {
    const order = find(params.order_id);
    if (!order) return response(404).json(notFound);
    return response(200).json(paid(order, "none"));
  }),
  http.post("/api/orders/{order_id}/confirm-paynow", ({ params, response }) => {
    const order = find(params.order_id);
    if (!order) return response(404).json(notFound);
    return response(200).json(paid(order, "paynow_manual"));
  }),
  http.post("/api/orders/{order_id}/payment-check", ({ params, response }) => {
    const order = find(params.order_id);
    if (!order) return response(404).json(notFound);
    const mock = paynowMock();
    if (mock === "uncertain") return response(502).json(uncertain);
    if (mock === "failed" || mock === "waiting") {
      const status = mock === "failed" ? "failed" : "open";
      return response(200).json({
        ...order,
        stripe_payment: { status, expires_at: inMinutes(60) },
      });
    }
    return response(200).json(paid(order, "paynow_stripe"));
  }),
  http.post("/api/orders/{order_id}/refunds/quote", ({ params, response }) => {
    if (!find(params.order_id)) return response(404).json(notFound);
    const { lines, amount_cents, gst_cents } = refund;
    return response(200).json({ lines, amount_cents, gst_cents });
  }),
  http.post("/api/orders/{order_id}/refunds", async ({ params, request, response }) => {
    if (!find(params.order_id)) return response(404).json(notFound);
    const { reason } = await request.json();
    return response(201).json({ ...refund, reason });
  }),
];
