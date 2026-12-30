import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { beforeEach, expect, test } from "vitest";
import App from "../../App.tsx";
import type { ApiErrorCode, Schemas } from "../../lib/api.ts";
import { formatDateTime, formatDay, singaporeDay } from "../../lib/dates.ts";
import { orders } from "../../mocks/handlers/orders.ts";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import OrdersPage from "./OrdersPage.tsx";

type Call = { path: string; search: string; key: string | null; body: unknown };

let calls: Call[];

beforeEach(() => {
  calls = [];
  server.events.removeAllListeners();
  server.events.on("request:start", async ({ request }) => {
    const { pathname, search } = new URL(request.url);
    const call: Call = {
      path: `${request.method} ${pathname}`,
      search,
      key: request.headers.get("Idempotency-Key"),
      body: null,
    };
    calls.push(call);
    if (request.method === "POST") call.body = await request.clone().json();
  });
});

const callsTo = (path: string) => calls.filter((call) => call.path === path);
const lastSearch = () => new URLSearchParams(callsTo("GET /api/orders").at(-1)?.search);

function open(path = "/orders") {
  const router = createMemoryRouter([{ path: "/orders", element: <OrdersPage /> }], {
    initialEntries: [path],
  });
  render(<App router={router} />);
  return router;
}

const failWith = (code: ApiErrorCode, status: number) =>
  HttpResponse.json({ error: { code, message: "Oops." } }, { status });

const table = async () => within(await screen.findByRole("table"));
const rowsOf = async () =>
  (await table())
    .getAllByRole("row")
    .slice(1)
    .map((row) => row.textContent);
const panel = async (name: string) => within(await screen.findByRole("complementary", { name }));
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const press = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));
const today = singaporeDay(new Date());
const order = (id: string) => orders.find((o) => o.id === id)!;

test("opens on today's orders, with their time, invoice, payment, total and status", async () => {
  open();
  const rows = await rowsOf();
  expect(rows).toEqual([
    "ORD-0010484:10 pm$12.85Unpaid",
    "ORD-0010473:58 pmINV-001047Cash$12.85Paid",
    "ORD-0010463:41 pmINV-001046PayNow, Stripe$12.85Part refunded",
    "ORD-0010453:30 pm$12.85Cancelled",
    "ORD-0010443:02 pmINV-001044PayNow, own QR$12.85Paid",
    "ORD-0010432:47 pmINV-001043Cash$12.85Refunded",
    "ORD-0010422:31 pmINV-001042No payment$0.00Paid",
  ]);
  expect(field("From").value).toBe(today);
  expect(field("To").value).toBe(today);
  expect(Object.fromEntries(lastSearch())).toEqual({ from: today, to: today });
});

test("announces loading", async () => {
  server.use(http.get("/api/orders", () => new Promise<never>(() => {})));
  open();
  expect(await screen.findByText("Loading")).toBeDefined();
});

test("a payment warning says what happened and opens its order", async () => {
  open();
  const link = (await screen.findAllByRole("link", { name: "ORD-001045" }))[0]!;
  expect(link.parentElement?.textContent).toBe(
    "ORD-001045: A $12.85 Stripe payment arrived after the order was cancelled. Refund it in your Stripe dashboard.",
  );
  await userEvent.click(link);
  const details = await panel("ORD-001045");
  expect(await details.findByText(/^A \$12\.85 Stripe payment arrived/)).toBeDefined();
  expect(details.queryByRole("link", { name: "Refund items" })).toBeNull();
});

test("a warning on an order paid another way says so", async () => {
  const warning: Schemas["PaymentWarning"] = {
    order_id: "order-1047",
    order_no: "ORD-001047",
    order_status: "paid",
    amount_cents: 1285,
    reason: "late_payment",
  };
  server.use(
    http.get("/api/orders/{order_id}", ({ response }) =>
      response(200).json({ ...order("order-1047"), payment_warnings: [warning] }),
    ),
  );
  open("/orders?order=order-1047");
  const details = await panel("ORD-001047");
  expect(await details.findByText(/after the order was paid another way/)).toBeDefined();
});

test("a warning after losing Stripe access does not say that a payment arrived", async () => {
  open("/orders?order=order-1040");
  const details = await panel("ORD-001040");
  expect(
    await details.findByText(
      "This order was cancelled because we lost access to your Stripe account. The customer may have paid $12.85 first. Check your Stripe dashboard.",
    ),
  ).toBeDefined();
  expect(details.queryByText(/payment arrived/)).toBeNull();
});

test("searches by number once typing stops, and can widen or clear the search", async () => {
  open();
  await table();
  await userEvent.type(field("Order or invoice number"), " 1041 ");
  expect(await screen.findByRole("heading", { name: "No orders match “1041”" })).toBeDefined();
  expect(screen.getByText(`This looked at orders on ${formatDay(today)}.`)).toBeDefined();
  expect(callsTo("GET /api/orders").length).toBeLessThan(5);
  expect(lastSearch().get("q")).toBe("1041");

  await press("Search all dates");
  await waitFor(async () => expect(await rowsOf()).toHaveLength(1));
  expect(Object.fromEntries(lastSearch())).toEqual({ q: "1041" });

  await userEvent.type(field("Order or invoice number"), "9");
  await press("Clear search");
  expect(field("Order or invoice number").value).toBe("");
  await waitFor(async () => expect(await rowsOf()).toHaveLength(orders.length));
});

test("days without orders name the dates", async () => {
  open();
  await table();
  fireEvent.change(field("From"), { target: { value: "2025-12-24" } });
  fireEvent.change(field("To"), { target: { value: "2025-12-25" } });
  expect(
    await screen.findByRole("heading", { name: "No orders from 24 Dec 2025 to 25 Dec 2025" }),
  ).toBeDefined();
});

test("dates in the wrong order are explained and not sent", async () => {
  open();
  await table();
  const before = calls.length;
  fireEvent.change(field("To"), { target: { value: "2025-12-25" } });
  expect(await screen.findByText("Choose the From date or later.")).toBeDefined();
  expect(field("To").getAttribute("aria-invalid")).toBe("true");
  expect(screen.queryByRole("table")).toBeNull();
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(calls).toHaveLength(before);
});

test("orders that did not load can be tried again", async () => {
  server.use(
    http.get("/api/orders", ({ response }) => response.untyped(failWith("INTERNAL_ERROR", 500)), {
      once: true,
    }),
  );
  open();
  expect((await screen.findByRole("alert")).textContent).toContain("Orders didn’t load");
  await press("Try again");
  expect(await rowsOf()).toHaveLength(7);
});

test("loads more orders from the cursor, and keeps the list when that fails", async () => {
  const [first, second] = [order("order-1048"), order("order-1047")];
  let failures = 1;
  const page = ({ id, order_no, status, payment_method, totals, created_at }: typeof first) => ({
    id,
    order_no,
    invoice_no: null,
    status,
    payment_method,
    total_cents: totals.total_cents,
    refunded_cents: 0,
    created_at,
    paid_at: null,
    sold_by: null,
  });
  server.use(
    http.get("/api/orders", ({ query, response }) => {
      const cursor = query.get("cursor");
      if (cursor && failures-- > 0) return response.untyped(failWith("INTERNAL_ERROR", 500));
      return response(200).json({
        orders: [page(cursor ? second : first)],
        next_cursor: cursor ? null : "next",
        payment_warnings: [],
      });
    }),
  );
  open();
  await press("Show more orders");
  expect((await screen.findByRole("alert")).textContent).toContain("More orders didn’t load.");
  expect(await rowsOf()).toHaveLength(1);

  await press("Show more orders");
  await waitFor(async () => expect(await rowsOf()).toHaveLength(2));
  expect(lastSearch().get("cursor")).toBe("next");
  expect(screen.queryByRole("button", { name: "Show more orders" })).toBeNull();
});

test("shows a part refunded order, and puts focus back on it after closing", async () => {
  const router = open();
  await userEvent.click((await table()).getByRole("link", { name: "ORD-001046" }));
  const details = await panel("ORD-001046");
  await details.findByText("Subtotal");
  const text = screen.getByRole("complementary").textContent;
  const { created_at, invoice } = order("order-1046");
  for (const part of [
    formatDateTime(created_at),
    "INV-001046",
    "Sold by owner@example.com",
    "Part refunded",
    "3 × Curry puff1 refunded$6.60",
    "Discount 10%−$1.65",
    "WELCOME2−$2.00",
    "Total$12.85",
    "Includes GST$1.06",
    "−$1.71",
    "Includes GST−$0.14",
    "Reason: Dropped",
  ]) {
    expect(text).toContain(part);
  }
  const link = details.getByRole("link", { name: /^Open invoice/ });
  expect(link.getAttribute("href")).toBe(invoice!.url);

  await press("Close");
  expect(router.state.location.search).toBe("");
  await waitFor(() =>
    expect(document.activeElement?.getAttribute("href")).toBe("/orders?order=order-1046"),
  );
});

test("an unpaid order offers payment, and no refund", async () => {
  open("/orders?order=order-1048");
  const details = await panel("ORD-001048");
  const pay = await details.findByRole("link", { name: "Take payment" });
  expect(pay.getAttribute("href")).toBe("/pay/order-1048");
  expect(details.queryByRole("link", { name: "Refund items" })).toBeNull();
});

test.each([
  ["fully refunded", "order-1043", "ORD-001043"],
  ["$0", "order-1042", "ORD-001042"],
])("a %s order cannot be refunded, even from a link", async (_, id, title) => {
  open(`/orders?order=${id}&view=refund`);
  const details = await panel(title);
  expect(await details.findByRole("link", { name: /^Open invoice/ })).toBeDefined();
  expect(details.queryByRole("link", { name: "Refund items" })).toBeNull();
});

test("GST is not shown for a shop that is not registered", async () => {
  const unregistered = order("order-1046");
  server.use(
    http.get("/api/orders/{order_id}", ({ response }) =>
      response(200).json({
        ...unregistered,
        totals: { ...unregistered.totals, gst_rate_bp: null, gst_cents: 0 },
      }),
    ),
  );
  open("/orders?order=order-1046");
  expect(await (await panel("ORD-001046")).findByText("Subtotal")).toBeDefined();
  expect(screen.queryByText(/GST/)).toBeNull();
});

test("an order does not say who sold it when that is not known", async () => {
  server.use(
    http.get("/api/orders/{order_id}", ({ response }) =>
      response(200).json({ ...order("order-1046"), sold_by: null }),
    ),
  );
  open("/orders?order=order-1046");
  expect(await (await panel("ORD-001046")).findByText("Subtotal")).toBeDefined();
  expect(screen.queryByText(/^Sold by/)).toBeNull();
});

test("an unknown order says so and goes back to the list", async () => {
  const router = open("/orders?order=nope");
  expect(await screen.findByRole("heading", { name: "We can’t find that order" })).toBeDefined();
  await press("Back to orders");
  expect(router.state.location.search).toBe("");
});

test("an order that did not load can be tried again", async () => {
  server.use(
    http.get(
      "/api/orders/{order_id}",
      ({ response }) => response.untyped(failWith("INTERNAL_ERROR", 500)),
      { once: true },
    ),
  );
  open("/orders?order=order-1047");
  expect(await screen.findByRole("heading", { name: "The order didn’t load" })).toBeDefined();
  await press("Try again");
  expect(await screen.findByText("Subtotal")).toBeDefined();
});

const REFUNDS = "POST /api/orders/order-1047/refunds";
const submitButton = () =>
  screen.findByRole<HTMLButtonElement>("button", { name: "Refund $5.45 in cash" });

async function openRefund() {
  const router = open("/orders?order=order-1047");
  await userEvent.click(await screen.findByRole("link", { name: "Refund items" }));
  await panel("Refund ORD-001047");
  return router;
}

async function fillRefund() {
  await press("Add one Kaya toast set");
  await press("Add one Curry puff");
  await userEvent.type(field("Reason"), " Wrong item served ");
}

test("refunds the amount the server quoted", async () => {
  const router = await openRefund();
  const idle = screen.getByRole<HTMLButtonElement>("button", { name: "Refund in cash" });
  expect(idle.disabled).toBe(true);
  await fillRefund();
  const button = await submitButton();
  expect(screen.getByText("Includes GST $0.45")).toBeDefined();
  expect(screen.getByText("$3.74")).toBeDefined();
  await userEvent.click(button);

  const details = await panel("ORD-001047");
  expect(details.getByText("Refunded $5.45 in cash")).toBeDefined();
  expect(screen.getByText("Refunded $5.45 in cash.")).toBeDefined();
  expect(router.state.location.search).toBe("?order=order-1047");
  expect(callsTo(REFUNDS)).toEqual([
    {
      path: REFUNDS,
      search: "",
      key: expect.stringMatching(/.+/) as string,
      body: {
        lines: [
          { line_id: "line-kaya-toast", qty: 1 },
          { line_id: "line-curry-puff", qty: 1 },
        ],
        reason: "Wrong item served",
        expected_cents: 545,
      },
    },
  ]);
});

test("cannot refund more than is left", async () => {
  open("/orders?order=order-1046&view=refund");
  await press("Add one Curry puff");
  await press("Add one Curry puff");
  const more = screen.getByRole<HTMLButtonElement>("button", { name: "Add one Curry puff" });
  expect(more.disabled).toBe(true);
  expect(screen.getByText("3 bought, 1 refunded")).toBeDefined();
});

test("needs a reason", async () => {
  await openRefund();
  await fillRefund();
  await userEvent.clear(field("Reason"));
  await userEvent.click(await submitButton());
  expect(screen.getByText("Enter a reason.")).toBeDefined();
  expect(document.activeElement).toBe(field("Reason"));
  expect(callsTo(REFUNDS)).toHaveLength(0);
});

test("an old amount cannot be refunded while the new one loads", async () => {
  await openRefund();
  await fillRefund();
  await submitButton();
  server.use(http.post("/api/orders/{order_id}/refunds/quote", () => new Promise<never>(() => {})));
  await press("Add one Kopi O");
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "Refund in cash" });
  expect(button.disabled).toBe(true);
});

test("an amount that did not load can be tried again", async () => {
  await openRefund();
  server.use(
    http.post(
      "/api/orders/{order_id}/refunds/quote",
      ({ response }) => response.untyped(failWith("INTERNAL_ERROR", 500)),
      { once: true },
    ),
  );
  await fillRefund();
  expect((await screen.findByRole("alert")).textContent).toContain(
    "The refund amount didn’t load.",
  );
  await press("Try again");
  expect((await submitButton()).disabled).toBe(false);
});

test("a changed amount is quoted again and needs another press", async () => {
  await openRefund();
  await fillRefund();
  const button = await submitButton();
  const changed: Schemas["RefundQuoteOut"] = {
    lines: [
      { line_id: "line-kaya-toast", name: "Kaya toast set", qty: 1, amount_cents: 374 },
      { line_id: "line-curry-puff", name: "Curry puff", qty: 1, amount_cents: 172 },
    ],
    amount_cents: 546,
    gst_cents: 45,
  };
  server.use(
    http.post("/api/orders/{order_id}/refunds/quote", ({ response }) =>
      response(200).json(changed),
    ),
    http.post(
      "/api/orders/{order_id}/refunds",
      ({ response }) => response.untyped(failWith("REFUND_CHANGED", 409)),
      { once: true },
    ),
  );
  await userEvent.click(button);
  expect((await screen.findByRole("alert")).textContent).toContain("The amount has changed.");
  expect(await screen.findByRole("button", { name: "Refund $5.46 in cash" })).toBeDefined();
  expect(callsTo(REFUNDS)).toHaveLength(1);
});

test("after an unclear answer, only the same refund can be sent again, with the same key", async () => {
  await openRefund();
  await fillRefund();
  const button = await submitButton();
  server.use(
    http.post(
      "/api/orders/{order_id}/refunds",
      ({ response }) => response.untyped(HttpResponse.error()),
      { once: true },
    ),
  );
  await userEvent.click(button);
  expect((await screen.findByRole("alert")).textContent).toContain(
    "We couldn’t confirm this refund.",
  );
  expect(field("Reason").disabled).toBe(true);
  for (const name of ["Add one Curry puff", "Remove one Curry puff"]) {
    expect(screen.getByRole<HTMLButtonElement>("button", { name }).disabled).toBe(true);
  }

  await press("Try again");
  await screen.findByText("Refunded $5.45 in cash");
  const [first, second] = callsTo(REFUNDS);
  expect(second).toEqual(first);
});

test("closing the refund form returns to the order", async () => {
  const router = await openRefund();
  await press("Back to the order");
  await panel("ORD-001047");
  expect(router.state.location.search).toBe("?order=order-1047");
  expect(callsTo(REFUNDS)).toHaveLength(0);
});
