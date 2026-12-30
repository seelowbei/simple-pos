import { onlineManager } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, HttpResponse } from "msw";
import { StrictMode } from "react";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import App from "../../App.tsx";
import type { Schemas } from "../../lib/api.ts";
import { addItem, linkOrder, readCart } from "../../lib/cart.ts";
import { orders } from "../../mocks/handlers/orders.ts";
import { demoPaymentSettings } from "../../mocks/handlers/settings.ts";
import { demoShop, signedInTo } from "../../mocks/handlers/shop.ts";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import { routes } from "../../router.tsx";

type Order = Schemas["OrderOut"];

const pending = orders[0]!;
const total = (total_cents: number): Order => ({
  ...pending,
  totals: { ...pending.totals, total_cents },
});

beforeEach(() => {
  addItem("item-kopi-o");
  linkOrder(pending.id);
});

afterEach(() => {
  server.events.removeAllListeners();
  sessionStorage.clear();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
});

const openDemo = (options?: Parameters<typeof open>[0]) => {
  sessionStorage.setItem("mock-session", "demo");
  return open(options);
};

const mockPayNow = (mock: string) => sessionStorage.setItem("mock-paynow", mock);

const serveOrder = (order: () => Order) =>
  server.use(http.get("/api/orders/{order_id}", ({ response }) => response(200).json(order())));

const serverError = (code: Schemas["ErrorCode"], status: number, message = "Not for cashiers.") =>
  HttpResponse.json({ error: { code, message } }, { status });

function recordCalls() {
  const calls: { action: string; body: unknown }[] = [];
  const listener = async ({ request }: { request: Request }) => {
    const action = new URL(request.url).pathname.split(`/orders/${pending.id}/`)[1];
    if (request.method !== "POST" || !action) return;
    const text = await request.clone().text();
    calls.push({ action, body: text ? JSON.parse(text) : null });
  };
  server.events.on("request:start", listener);
  return calls;
}

function open({ wide = true, path = `/pay/${pending.id}` } = {}) {
  vi.stubGlobal("matchMedia", (query: string) =>
    Object.assign(new EventTarget(), { matches: wide, media: query }),
  );
  const router = createMemoryRouter(routes, { initialEntries: ["/pos", path] });
  render(
    <StrictMode>
      <App router={router} />
    </StrictMode>,
  );
  return router;
}

const button = (name: string | RegExp) => screen.findByRole("button", { name });
const heading = (name: string) => screen.findByRole("heading", { name });
const click = async (name: string | RegExp) => userEvent.click(await button(name));
const openTab = async (name: string) => userEvent.click(await screen.findByRole("tab", { name }));
const isDisabled = (element: HTMLElement) => (element as HTMLButtonElement).disabled;
const donePage = () => heading("$12.85 paid");

test("asks how the customer is paying, and makes no QR for cash", async () => {
  const calls = recordCalls();
  open();
  await heading("How is the customer paying?");
  expect(screen.queryByRole("tab", { selected: true })).toBeNull();
  await openTab("Cash");
  await screen.findByRole("textbox", { name: "Cash received" });
  expect(screen.queryByRole("heading", { name: "How is the customer paying?" })).toBeNull();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  await click("Cancel and edit cart");
  await heading("Current sale");
  expect(calls.map(({ action }) => action)).toEqual(["cancel"]);
});

test("cash: the change is shown, then the done page, and the cart is cleared", async () => {
  const calls = recordCalls();
  const router = open();
  await openTab("Cash");
  await screen.findByRole("textbox", { name: "Cash received" });
  expect(isDisabled(await button("Record cash payment"))).toBe(true);
  await userEvent.type(screen.getByRole("textbox", { name: "Cash received" }), "10");
  expect(screen.getByText("Still to pay").nextSibling?.textContent).toBe("$2.85");
  expect(isDisabled(await button("Record cash payment"))).toBe(true);
  await click("$20");
  expect(screen.getByText("Change to give").nextSibling?.textContent).toBe("$7.15");
  await click("Record cash payment");
  await donePage();
  expect(screen.getByText("Change to give").nextSibling?.textContent).toBe("$7.15");
  expect(calls.at(-1)).toEqual({ action: "pay/cash", body: { received_cents: 2000 } });
  expect(router.state.location.pathname).toBe(`/done/${pending.id}`);
  expect(readCart().lines).toEqual([]);
});

test("cash on a phone uses the keypad on the page, not the phone’s keyboard", async () => {
  open({ wide: false });
  await openTab("Cash");
  const field = await screen.findByRole<HTMLInputElement>("textbox", { name: "Cash received" });
  expect(field.inputMode).toBe("none");
  for (const digit of ["1", "5", "00"]) await click(digit);
  expect(field.value).toBe("$15.00");
  await click("Delete last digit");
  expect(field.value).toBe("$1.50");
});

test("cash refused by the server says why, and an unclear answer does not", async () => {
  server.use(
    http.post("/api/orders/{order_id}/pay/cash", ({ response }) =>
      response.untyped(serverError("CASH_TOO_LOW", 422, "The cash is less than the total.")),
    ),
  );
  open();
  await openTab("Cash");
  await click("Exact");
  await waitFor(async () => expect(isDisabled(await button("Record cash payment"))).toBe(false));
  await click("Record cash payment");
  expect(await screen.findByText("The cash is less than the total.")).toBeDefined();
  server.use(
    http.post("/api/orders/{order_id}/pay/cash", ({ response }) =>
      response.untyped(HttpResponse.error()),
    ),
  );
  await click("Record cash payment");
  expect(await screen.findByText("We can’t tell if this was recorded.")).toBeDefined();
  expect(readCart().lines).toHaveLength(1);
});

test("Stripe PayNow asks for one QR, and the page moves on when the server says it is paid", async () => {
  const calls = recordCalls();
  let order = pending;
  serveOrder(() => order);
  openDemo();
  await openTab("Stripe PayNow");
  expect(await screen.findByRole("img", { name: /^PayNow QR/ })).toBeDefined();
  expect(screen.getByText("Waiting for payment")).toBeDefined();
  expect(screen.getByText(/This QR expires in 60 minutes/)).toBeDefined();
  expect(screen.queryByText("Demo: do not pay")).toBeNull();
  expect(calls).toEqual([{ action: "pay/paynow", body: { method: "stripe" } }]);
  order = { ...orders[1]!, id: pending.id, payment_method: "paynow_stripe", change_cents: null };
  await donePage();
  expect(screen.queryByText("Change to give")).toBeNull();
  expect(readCart().lines).toEqual([]);
});

test("Check payment asks Stripe at most once every 5 seconds", async () => {
  mockPayNow("waiting");
  const calls = recordCalls();
  openDemo();
  await openTab("Stripe PayNow");
  await click("Check payment");
  expect(await screen.findByText("Stripe hasn’t received this payment yet.")).toBeDefined();
  await click("Check payment");
  expect(calls.filter(({ action }) => action === "payment-check")).toHaveLength(1);
  expect(readCart().lines).toHaveLength(1);
});

test("a failed check keeps the QR and warns against another payment", async () => {
  server.use(
    http.post("/api/orders/{order_id}/payment-check", ({ response }) =>
      response.untyped(serverError("STRIPE_ERROR", 502)),
    ),
  );
  openDemo();
  await openTab("Stripe PayNow");
  await click("Check payment");
  expect(await screen.findByText("We couldn’t check with Stripe.")).toBeDefined();
  expect(screen.getByRole("img", { name: /^PayNow QR/ })).toBeDefined();
});

test("an expired QR is replaced by a message and New QR", async () => {
  server.use(
    http.post("/api/orders/{order_id}/pay/paynow", ({ response }) =>
      response(200).json({
        method: "stripe",
        amount_cents: 1285,
        qr_data: "Mock QR: do not pay",
        expires_at: new Date(Date.now() - 1000).toISOString(),
      }),
    ),
  );
  openDemo();
  await openTab("Stripe PayNow");
  await heading("This QR has expired");
  expect(screen.queryByRole("img", { name: /^PayNow QR/ })).toBeNull();
  server.resetHandlers();
  await click("New QR");
  expect(await screen.findByRole("img", { name: /^PayNow QR/ })).toBeDefined();
});

test("a failed payment offers a new QR and cash", async () => {
  mockPayNow("failed");
  serveOrder(() => ({
    ...pending,
    stripe_payment: { status: "failed", expires_at: new Date(Date.now() + 60_000).toISOString() },
  }));
  openDemo();
  await openTab("Stripe PayNow");
  await heading("The payment didn’t go through");
  expect(await button("New QR")).toBeDefined();
  await click("Pay with cash");
  expect(await screen.findByRole("textbox", { name: "Cash received" })).toBeDefined();
});

test.each(["cancel", "cash", "check"])(
  "an uncertain payment found by %s allows only another check",
  async (action) => {
    mockPayNow("uncertain");
    openDemo();
    await openTab("Stripe PayNow");
    if (action === "cancel") await click("Cancel and edit cart");
    if (action === "check") await click("Check payment");
    if (action === "cash") {
      await screen.findByRole("img", { name: /^PayNow QR/ });
      await openTab("Cash");
      await click("Exact");
      await click("Record cash payment");
    }
    await heading("We can’t confirm this payment yet");
    expect(screen.queryByRole("tab")).toBeNull();
    const main = within(screen.getByRole("main"));
    expect(main.getAllByRole("button").map((b) => b.textContent)).toEqual(["Check payment"]);
    expect(screen.queryByRole("button", { name: "Cancel and edit cart" })).toBeNull();
    expect(readCart().lines).toHaveLength(1);
  },
);

test("a clear answer after an uncertain payment brings the choices back", async () => {
  mockPayNow("uncertain");
  openDemo();
  await openTab("Stripe PayNow");
  await click("Cancel and edit cart");
  await heading("We can’t confirm this payment yet");
  mockPayNow("failed");
  await click("Check payment");
  await heading("The payment didn’t go through");
  expect(screen.getByRole("tab", { name: "Cash" })).toBeDefined();
  expect(await button("Cancel and edit cart")).toBeDefined();
});

test("when Stripe does not answer, the shop’s own QR can be used", async () => {
  mockPayNow("stripe-error");
  const calls = recordCalls();
  openDemo();
  await openTab("Stripe PayNow");
  await heading("Stripe isn’t responding");
  expect(await button("Try again")).toBeDefined();
  await click("Use SG PayNow");
  expect(await screen.findByRole("img", { name: "The shop’s own PayNow QR" })).toBeDefined();
  expect(screen.getByText("Demo: do not pay")).toBeDefined();
  expect(calls.at(-1)).toEqual({ action: "pay/paynow", body: { method: "system" } });
  await click("Payment received");
  await donePage();
  expect(calls.at(-1)?.action).toBe("confirm-paynow");
  expect(readCart().lines).toEqual([]);
});

test.each([
  [true, "This QR moves real money. In a real shop, check your bank app for"],
  [false, "This QR moves real money. Check your bank app for"],
])("with the shop’s own QR, the reminder fits the shop (demo: %s)", async (is_demo, start) => {
  server.use(
    http.get("/api/me", ({ response }) => response(200).json(signedInTo({ ...demoShop, is_demo }))),
  );
  open();
  await openTab(is_demo ? "SG PayNow" : "PayNow");
  const reminder = await screen.findByText(/bank app for/);
  await waitFor(() => expect(reminder.textContent?.startsWith(start)).toBe(true));
});

test("the shop’s own QR is not offered without PayNow details", async () => {
  mockPayNow("stripe-error");
  server.use(
    http.get("/api/settings/payments", ({ response }) =>
      response(200).json({ ...demoPaymentSettings, paynow: null }),
    ),
  );
  openDemo();
  await openTab("Stripe PayNow");
  await heading("Stripe isn’t responding");
  expect(screen.queryByRole("button", { name: "Use SG PayNow" })).toBeNull();
});

test.each([
  ["tab", () => openTab("Cash")],
  ["menu", async () => userEvent.click(await screen.findByRole("link", { name: "Orders" }))],
  ["cancel", () => click("Cancel and edit cart")],
])("leaving the shop’s own QR by %s asks about a transfer first", async (_, leave) => {
  const router = open();
  await openTab("PayNow");
  await screen.findByRole("img", { name: "The shop’s own PayNow QR" });
  await leave();
  await screen.findByRole("alertdialog", { name: "Did a transfer arrive?" });
  await click("Go back to the QR");
  expect(screen.getByRole("img", { name: "The shop’s own PayNow QR" })).toBeDefined();
  expect(router.state.location.pathname).toBe(`/pay/${pending.id}`);
  await leave();
  await click("No transfer arrived");
  await waitFor(() =>
    expect(screen.queryByRole("img", { name: "The shop’s own PayNow QR" })).toBeNull(),
  );
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("without PayNow, cash opens first and settings are linked", async () => {
  server.use(
    http.get("/api/settings/payments", ({ response }) =>
      response(200).json({ stripe_ready: false, paynow: null }),
    ),
  );
  const calls = recordCalls();
  open();
  await screen.findByRole("textbox", { name: "Cash received" });
  expect(isDisabled(screen.getByRole("tab", { name: "PayNow" }))).toBe(true);
  const link = screen.getByRole("link", { name: "Set it up in payment settings" });
  expect(link.getAttribute("href")).toBe("/settings/payments");
  expect(calls).toEqual([]);
});

const tabs = async () =>
  (await screen.findAllByRole("tab")).map((tab) => [tab.textContent, !isDisabled(tab)]);

test("only the demo shop is offered Stripe", async () => {
  open();
  await heading("How is the customer paying?");
  expect(await tabs()).toEqual([
    ["Cash", true],
    ["PayNow", true],
  ]);
  expect(screen.queryByText(/Stripe/)).toBeNull();
});

test("the demo shop is offered three methods, and each PayNow method makes its own QR", async () => {
  const calls = recordCalls();
  openDemo();
  await heading("How is the customer paying?");
  expect(await tabs()).toEqual([
    ["Cash", true],
    ["SG PayNow", true],
    ["Stripe PayNow", true],
  ]);
  await openTab("Stripe PayNow");
  await screen.findByRole("img", { name: /^PayNow QR/ });
  await openTab("SG PayNow");
  await screen.findByRole("img", { name: "The shop’s own PayNow QR" });
  expect(screen.getByText("Demo: do not pay")).toBeDefined();
  await openTab("Stripe PayNow");
  await click("No transfer arrived");
  await screen.findByRole("img", { name: /^PayNow QR/ });
  await openTab("Cash");
  await openTab("Stripe PayNow");
  await screen.findByRole("img", { name: /^PayNow QR/ });
  expect(calls.map(({ body }) => body)).toEqual([
    { method: "stripe" },
    { method: "system" },
    { method: "stripe" },
  ]);
});

test.each([
  ["at exactly $0.50", 50, {}, true, null],
  ["under $0.50", 49, {}, false, "Stripe can’t take less than $0.50."],
  [
    "before its account is ready",
    1285,
    { stripe_ready: false },
    false,
    "Stripe PayNow isn’t available right now.",
  ],
])("the demo shop %s", async (_, cents, settings, offered, reason) => {
  serveOrder(() => total(cents));
  server.use(
    http.get("/api/settings/payments", ({ response }) =>
      response(200).json({ ...demoPaymentSettings, ...settings }),
    ),
  );
  openDemo();
  await heading("How is the customer paying?");
  expect(isDisabled(screen.getByRole("tab", { name: "SG PayNow" }))).toBe(false);
  expect(isDisabled(screen.getByRole("tab", { name: "Stripe PayNow" }))).toBe(!offered);
  if (reason) expect(screen.getByText(reason)).toBeDefined();
});

test("the demo shop without any PayNow opens cash, with no link to its locked settings", async () => {
  mockPayNow("unavailable");
  openDemo();
  await screen.findByRole("textbox", { name: "Cash received" });
  expect(screen.getByText("SG PayNow isn’t available right now.")).toBeDefined();
  expect(screen.queryByRole("link", { name: /payment settings/ })).toBeNull();
});

test("cancelling returns to the same cart", async () => {
  const calls = recordCalls();
  const router = openDemo({ wide: false });
  await openTab("Stripe PayNow");
  await screen.findByRole("img", { name: /^PayNow QR/ });
  await click("Cancel order");
  await heading("Current sale");
  expect(router.state.location).toMatchObject({ pathname: "/pos", search: "?view=sale" });
  expect(calls.at(-1)?.action).toBe("cancel");
  expect(readCart().lines).toEqual([{ item_id: "item-kopi-o", qty: 1 }]);
});

test("an order that was paid meanwhile opens the done page instead of cancelling", async () => {
  let order = pending;
  serveOrder(() => order);
  server.use(
    http.post("/api/orders/{order_id}/cancel", ({ response }) => {
      order = { ...orders[1]!, id: pending.id };
      return response.untyped(serverError("ORDER_NOT_PENDING", 409));
    }),
  );
  openDemo();
  await openTab("Stripe PayNow");
  await click("Cancel and edit cart");
  await donePage();
  expect(readCart().lines).toEqual([]);
});

test("paying an older order keeps a newer sale", async () => {
  addItem("item-teh-tarik");
  openDemo();
  await openTab("Stripe PayNow");
  await click("Check payment");
  await donePage();
  expect(readCart().lines).toHaveLength(2);
});

test("a $0 order completes by itself, once", async () => {
  serveOrder(() => total(0));
  const calls = recordCalls();
  open();
  await screen.findByText(/^Invoice INV/);
  expect(calls).toEqual([{ action: "pay/none", body: null }]);
  expect(readCart().lines).toEqual([]);
});

test("a $0 order that fails can be tried again or cancelled", async () => {
  serveOrder(() => total(0));
  server.use(
    http.post(
      "/api/orders/{order_id}/pay/none",
      ({ response }) => response.untyped(serverError("INTERNAL_ERROR", 500)),
      {
        once: true,
      },
    ),
  );
  open();
  await heading("The sale isn’t finished");
  expect(await button("Cancel and edit cart")).toBeDefined();
  expect(readCart().lines).toHaveLength(1);
  await click("Try again");
  await screen.findByText(/^Invoice INV/);
});

test("offline disables payment and cancelling", async () => {
  open();
  await openTab("Cash");
  await click("Exact");
  await waitFor(async () => expect(isDisabled(await button("Record cash payment"))).toBe(false));
  act(() => onlineManager.setOnline(false));
  expect(await screen.findByText("You’re offline.")).toBeDefined();
  expect(isDisabled(await button("Record cash payment"))).toBe(true);
  expect(isDisabled(await button("Cancel and edit cart"))).toBe(true);
});

test("loading is announced", async () => {
  server.use(http.get("/api/orders/{order_id}", () => delay("infinite")));
  open();
  expect(await screen.findByText("Loading payment")).toBeDefined();
});

test("an order that did not load can be tried again", async () => {
  server.use(
    http.get("/api/orders/{order_id}", ({ response }) =>
      response.untyped(serverError("INTERNAL_ERROR", 500)),
    ),
  );
  open();
  await heading("The order didn’t load");
  server.resetHandlers();
  await click("Try again");
  await heading("How is the customer paying?");
});

test.each([
  ["order-none", "We can’t find that order"],
  ["order-1045", "This order was cancelled"],
])("%s cannot be paid", async (id, title) => {
  open({ path: `/pay/${id}` });
  await heading(title);
  expect(screen.getByRole("link", { name: "Go to Sell" })).toBeDefined();
});

test("a cashier is told to ask the owner to set PayNow up", async () => {
  sessionStorage.setItem("mock-session", "cashier");
  mockPayNow("unavailable");
  open();
  expect(await screen.findByText(/Ask the shop owner to set it up\./)).toBeDefined();
  expect(screen.queryByRole("link", { name: /payment settings/ })).toBeNull();
});

test("switching shop from the shop's QR asks about a transfer before it switches", async () => {
  sessionStorage.setItem("mock-session", "two-shops");
  const router = open();
  await openTab("PayNow");
  await screen.findByRole("img", { name: /PayNow QR/ });
  await click("Tiong Lane Cafe, switch shop");
  await userEvent.click(await screen.findByRole("menuitemradio", { name: /Teh House/ }));
  await click("Go back to the QR");
  expect(router.state.location.pathname).toBe(`/pay/${pending.id}`);
  expect(await button("Tiong Lane Cafe, switch shop")).toBeDefined();

  await click("Tiong Lane Cafe, switch shop");
  await userEvent.click(await screen.findByRole("menuitemradio", { name: /Teh House/ }));
  await click("No transfer arrived");
  expect(await button("Teh House, switch shop")).toBeDefined();
  expect(router.state.location.pathname).toBe("/pos");
});
