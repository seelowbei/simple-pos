import type { Schemas } from "../../lib/api.ts";
import { http, notFound } from "../http.ts";
import { priceCart, splitTotal } from "../pricing.ts";
import { quoteRefund, withRefund } from "../refunds.ts";

type Order = Schemas["OrderOut"];

const singaporeDay = (date: Date) =>
  new Date(date.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** Orders are dated today, or the page would open with an empty list. */
const today = (time: string) =>
  new Date(`${singaporeDay(new Date())}T${time}:00+08:00`).toISOString();
const daysBefore = (iso: string, days: number) =>
  new Date(Date.parse(iso) - days * 24 * 60 * 60 * 1000).toISOString();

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
  created_at: today("16:10"),
  paid_at: null,
  sold_by: "owner@example.com",
  invoice: null,
  refunds: [],
  stripe_payment: null,
  payment_warnings: [],
};

const paid = (order: Order, payment_method: Order["payment_method"]): Order => ({
  ...order,
  status: "paid",
  payment_method,
  paid_at: order.created_at,
  invoice: {
    invoice_no: order.order_no.replace("ORD", "INV"),
    issued_at: order.created_at,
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
  created_at: today("16:30"),
};

const warning: Schemas["PaymentWarning"] = {
  order_id: "order-1045",
  order_no: "ORD-001045",
  order_status: "cancelled",
  amount_cents: 1285,
  reason: "late_payment",
};

const accessLost: Schemas["PaymentWarning"] = {
  order_id: "order-1040",
  order_no: "ORD-001040",
  order_status: "cancelled",
  amount_cents: 1285,
  reason: "access_lost",
};

function fullyRefunded(order: Order): Order {
  const everything = order.lines.map(({ id, qty }) => ({ line_id: id, qty }));
  const reason = "Order made twice";
  return withRefund(order, { ...refund, ...quoteRefund(order, everything)!, reason });
}

export const orders: Order[] = [
  pending,
  paidCash(
    { ...pending, id: "order-1047", order_no: "ORD-001047", created_at: today("15:58") },
    1500,
  ),
  {
    ...withRefund(
      paid(
        { ...pending, id: "order-1046", order_no: "ORD-001046", created_at: today("15:41") },
        "paynow_stripe",
      ),
      refund,
    ),
    stripe_payment: { status: "succeeded", expires_at: "2026-12-29T09:10:00Z" },
  },
  {
    ...pending,
    id: warning.order_id,
    order_no: warning.order_no,
    status: "cancelled",
    created_at: today("15:30"),
    stripe_payment: { status: "succeeded", expires_at: "2026-12-29T09:10:00Z" },
    payment_warnings: [warning],
  },
  paid(
    { ...pending, id: "order-1044", order_no: "ORD-001044", created_at: today("15:02") },
    "paynow_manual",
  ),
  fullyRefunded(
    paidCash(
      { ...pending, id: "order-1043", order_no: "ORD-001043", created_at: today("14:47") },
      1285,
    ),
  ),
  paid(
    {
      ...pending,
      id: "order-1042",
      order_no: "ORD-001042",
      created_at: today("14:31"),
      lines: [line("kopi-o", "Kopi O", 160, 1, 0)],
      totals: {
        subtotal_cents: 160,
        discount_percent: 0,
        discount_cents: 0,
        promo_code: "WELCOME2",
        promo_cents: 160,
        total_cents: 0,
        gst_rate_bp: 900,
        gst_cents: 0,
      },
    },
    "none",
  ),
  paidCash(
    {
      ...pending,
      id: "order-1041",
      order_no: "ORD-001041",
      created_at: daysBefore(today("14:10"), 1),
    },
    2000,
  ),
  {
    ...pending,
    id: accessLost.order_id,
    order_no: accessLost.order_no,
    status: "cancelled",
    created_at: daysBefore(today("13:55"), 1),
    stripe_payment: { status: "cancelled", expires_at: "2026-12-29T09:10:00Z" },
    payment_warnings: [accessLost],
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
  sold_by: order.sold_by,
});

// Set mock-paynow in sessionStorage. Check payment reveals waiting, failed, and uncertain outcomes.
const paynowMock = () => sessionStorage.getItem("mock-paynow");

const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

const uncertain = {
  error: { code: "PAYMENT_UNCERTAIN", message: "Stripe has not confirmed this payment." },
} as const;

const find = (id: string) => orders.find((order) => order.id === id);

const nothingToRefund = {
  error: { code: "NOTHING_TO_REFUND", message: "These items have already been refunded." },
} as const;

const refundChanged = {
  error: { code: "REFUND_CHANGED", message: "The refund amount has changed." },
} as const;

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
  http.get("/api/orders", ({ query, response }) => {
    const [from, to] = [query.get("from"), query.get("to")];
    const text = (query.get("q") ?? "").toUpperCase();
    const found = orders.filter(({ order_no, invoice, created_at }) => {
      const day = singaporeDay(new Date(created_at));
      const numbers = [order_no, invoice?.invoice_no ?? ""];
      return (
        (!from || day >= from) && (!to || day <= to) && numbers.some((no) => no.includes(text))
      );
    });
    return response(200).json({
      orders: found.map(summary),
      next_cursor: null,
      payment_warnings: found.flatMap((order) => order.payment_warnings),
    });
  }),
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
    if (mock === "stripe-error" && method === "stripe") {
      const message = "Stripe did not answer.";
      return response(502).json({ error: { code: "STRIPE_ERROR", message } });
    }
    const qr = { amount_cents: order.totals.total_cents, qr_data: "Mock QR: do not pay" };
    return response(200).json(
      method === "system"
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
  http.post("/api/orders/{order_id}/refunds/quote", async ({ params, request, response }) => {
    const order = find(params.order_id);
    if (!order) return response(404).json(notFound);
    const quote = quoteRefund(order, (await request.json()).lines);
    return quote ? response(200).json(quote) : response(422).json(nothingToRefund);
  }),
  http.post("/api/orders/{order_id}/refunds", async ({ params, request, response }) => {
    const order = find(params.order_id);
    if (!order) return response(404).json(notFound);
    const { lines, reason, expected_cents } = await request.json();
    const quote = quoteRefund(order, lines);
    if (!quote) return response(422).json(nothingToRefund);
    if (quote.amount_cents !== expected_cents) return response(409).json(refundChanged);
    const refund_no = order.refunds.length + 1;
    const created_at = new Date().toISOString();
    return response(201).json({
      ...quote,
      id: `refund-${refund_no}`,
      refund_no,
      reason,
      created_at,
    });
  }),
];
