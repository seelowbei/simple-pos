import { onlineManager } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import App from "../../App.tsx";
import type { Schemas } from "../../lib/api.ts";
import { addItem, readCart, setDiscount, setPromoCode, setQuantity } from "../../lib/cart.ts";
import { items } from "../../mocks/handlers/items.ts";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import { routes } from "../../router.tsx";

afterEach(() => {
  sessionStorage.clear();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
});

function open({ wide = true, path = "/pos" } = {}) {
  vi.stubGlobal("matchMedia", (query: string) =>
    Object.assign(new EventTarget(), { matches: wide, media: query }),
  );
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />);
  return router;
}

const panel = async () => within(await screen.findByRole("complementary"));
const pay = (name: string | RegExp) => screen.findByRole("button", { name });
const isDisabled = (element: HTMLElement) => (element as HTMLButtonElement).disabled;

const serverError = (code: Schemas["ErrorCode"], status: number, message = "Not for cashiers.") =>
  HttpResponse.json({ error: { code, message } }, { status });

function recordRequests(method: "quote" | "order") {
  const sent: { body: unknown; key: string | null }[] = [];
  const path = method === "quote" ? "/api/cart/quote" : "/api/orders";
  server.use(
    http.post(path, async ({ request }) => {
      sent.push({
        body: await request.clone().json(),
        key: request.headers.get("Idempotency-Key"),
      });
    }),
  );
  return sent;
}

test("choosing items builds a sale priced by the server", async () => {
  open();
  await userEvent.click(await screen.findByRole("button", { name: /^Kopi O/ }));
  await userEvent.click(screen.getByRole("button", { name: /^Kopi O/ }));
  await userEvent.click(screen.getByRole("button", { name: /^Teh tarik/ }));
  expect(screen.getByRole("button", { name: /^Kopi O.*2 in sale/ })).toBeDefined();
  expect(isDisabled(await pay("Pay $5.10"))).toBe(false);
  expect((await panel()).getByText("Includes GST $0.42")).toBeDefined();
});

test("hidden items are not for sale", async () => {
  open();
  await screen.findByRole("button", { name: /^Kopi O/ });
  expect(screen.queryByText("Barley water")).toBeNull();
});

test("the discount and promo code are sent without any price, and shown with a minus sign", async () => {
  setQuantity("item-kaya-toast", 3);
  const sent = recordRequests("quote");
  open();
  const sale = await panel();
  await userEvent.type(sale.getByRole("textbox", { name: "Discount %" }), "10");
  await userEvent.type(sale.getByRole("textbox", { name: "Promo code" }), "welcome2");
  await pay("Pay $10.96");
  expect(sale.getByText("−$1.44")).toBeDefined();
  expect(sale.getByText("WELCOME2").nextSibling?.textContent).toBe("−$2.00");
  expect(sent.at(-1)?.body).toEqual({
    lines: [{ item_id: "item-kaya-toast", qty: 3 }],
    discount_percent: 10,
    promo_code: "WELCOME2",
  });
});

test("several quick taps ask for one quote", async () => {
  const sent = recordRequests("quote");
  open();
  const kopi = await screen.findByRole("button", { name: /^Kopi O/ });
  for (let i = 0; i < 4; i++) await userEvent.click(kopi);
  await pay("Pay $6.40");
  expect(sent).toHaveLength(1);
});

test("Pay waits for the total of the latest change", async () => {
  addItem("item-kopi-o");
  open();
  await pay("Pay $1.60");
  await userEvent.click(screen.getByRole("button", { name: "Add one Kopi O" }));
  expect(isDisabled(await pay("Pay"))).toBe(true);
  expect(isDisabled(await pay("Pay $3.20"))).toBe(false);
});

test("search matches the name or SKU, and can be cleared", async () => {
  open();
  await screen.findByRole("button", { name: /^Kopi O/ });
  const search = screen.getByRole("searchbox", { name: "Search name or SKU" });
  await userEvent.type(search, "fd-01");
  expect(screen.queryByRole("button", { name: /^Kopi O/ })).toBeNull();
  expect(screen.getByRole("button", { name: /^Kaya toast set/ })).toBeDefined();
  await userEvent.clear(search);
  await userEvent.type(search, "kopi peng");
  expect(screen.getByRole("heading", { name: "No items match “kopi peng”" })).toBeDefined();
  await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect(screen.getByRole("button", { name: /^Kopi O/ })).toBeDefined();
});

test("loading is announced and the empty sale cannot be paid", async () => {
  server.use(http.get("/api/items", () => delay("infinite")));
  open();
  expect(await screen.findByText("Loading items")).toBeDefined();
  expect((await panel()).getByRole("heading", { name: "No items yet" })).toBeDefined();
  expect(isDisabled(await pay("Pay"))).toBe(true);
});

test.each([
  [[], "Add your first item", "Add item"],
  [items.filter((item) => !item.active), "No items on sale", "Go to Items"],
])("a shop with nothing to sell links to the items page", async (list, title, action) => {
  server.use(http.get("/api/items", ({ response }) => response(200).json(list)));
  open();
  expect(await screen.findByRole("heading", { name: title })).toBeDefined();
  const link = await screen.findByRole("link", { name: action });
  expect(link.getAttribute("href")).toBe("/items");
});

test("when items do not load, the sale is kept and one press tries again", async () => {
  addItem("item-kopi-o");
  let calls = 0;
  server.use(
    http.get("/api/items", ({ response }) => {
      calls += 1;
      return calls === 1 ? response.untyped(serverError("INTERNAL_ERROR", 500)) : undefined;
    }),
  );
  open();
  const alert = await screen.findByText("Items didn’t load");
  expect(alert.parentElement?.textContent).toContain("Your current sale is still here.");
  await pay("Pay $1.60");
  expect(calls).toBe(1);
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("button", { name: /^Teh tarik/ })).toBeDefined();
});

test("every problem is marked, and the total is hidden until they are fixed", async () => {
  addItem("item-kaya-toast");
  addItem("item-barley-water");
  setDiscount("50");
  setPromoCode("KOPI10");
  open();
  const sale = await panel();
  expect((await sale.findByRole("alert")).textContent).toContain("This sale needs 3 changes");
  expect(sale.getByText("No longer on sale")).toBeDefined();
  const discount = sale.getByRole("textbox", { name: "Discount %" });
  const promo = sale.getByRole("textbox", { name: "Promo code" });
  expect(discount.getAttribute("aria-invalid")).toBe("true");
  expect(sale.getByText("The discount can be at most 20%.")).toBeDefined();
  expect(sale.getByText("This code has reached its limit.")).toBeDefined();
  expect(sale.queryByText("Subtotal")).toBeNull();
  expect(isDisabled(await pay("Pay"))).toBe(true);

  await userEvent.click(sale.getByRole("button", { name: "Remove Barley water" }));
  await userEvent.clear(discount);
  await userEvent.clear(promo);
  expect(isDisabled(await pay("Pay $4.80"))).toBe(false);
  expect(sale.queryByRole("alert")).toBeNull();
});

test.each([
  ["10.5", "Enter a whole number, such as 10."],
  ["200", "The discount can be at most 20%."],
])("a discount of %s is explained and not sent", async (typed, message) => {
  addItem("item-kopi-o");
  setDiscount(typed);
  const sent = recordRequests("quote");
  open();
  expect(await screen.findByText(message)).toBeDefined();
  await waitFor(() => expect(sent).not.toHaveLength(0));
  expect(sent[0]?.body).toMatchObject({ discount_percent: 0 });
  expect(isDisabled(await pay("Pay"))).toBe(true);
});

test("a sale over the limit says so", async () => {
  setQuantity("item-kaya-toast", 200);
  open();
  const alert = await (await panel()).findByRole("alert");
  expect(alert.textContent).toContain("This sale needs 1 change ");
  expect(alert.textContent).toContain("The total can be at most $500.00.");
});

test("when the total does not load, Pay is disabled until a retry works", async () => {
  addItem("item-kopi-o");
  server.use(
    http.post(
      "/api/cart/quote",
      ({ response }) => response.untyped(serverError("INTERNAL_ERROR", 500)),
      { once: true },
    ),
  );
  open();
  expect(await screen.findByText("The total didn’t load.")).toBeDefined();
  expect(isDisabled(await pay("Pay"))).toBe(true);
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(isDisabled(await pay("Pay $1.60"))).toBe(false);
});

test("being offline keeps the sale and disables Pay until the connection is back", async () => {
  addItem("item-kopi-o");
  open();
  await pay("Pay $1.60");
  act(() => onlineManager.setOnline(false));
  expect((await panel()).getByRole("alert").textContent).toContain("You’re offline.");
  expect(isDisabled(await pay("Pay $1.60"))).toBe(true);
  await userEvent.click(screen.getByRole("button", { name: "Add one Kopi O" }));
  expect(screen.getByText("The total appears once you’re connected again.")).toBeDefined();
  act(() => onlineManager.setOnline(true));
  expect(isDisabled(await pay("Pay $3.20"))).toBe(false);
});

test("Pay creates the order, opens its payment page and keeps the cart", async () => {
  setQuantity("item-kopi-o", 2);
  const sent = recordRequests("order");
  const router = open();
  await userEvent.click(await pay("Pay $3.20"));
  await waitFor(() => expect(router.state.location.pathname).toBe("/pay/order-1048"));
  expect(sent).toHaveLength(1);
  expect(sent[0]?.key).toBeTruthy();
  expect(sent[0]?.body).toEqual({
    lines: [{ item_id: "item-kopi-o", qty: 2 }],
    discount_percent: 0,
    promo_code: null,
  });
  expect(readCart()).toMatchObject({ lines: [{ item_id: "item-kopi-o", qty: 2 }], orderKey: null });
});

test("trying Pay again after a lost answer repeats the same order", async () => {
  addItem("item-kopi-o");
  server.use(http.post("/api/orders", () => HttpResponse.error(), { once: true }));
  const sent = recordRequests("order");
  const router = open();
  await userEvent.click(await pay("Pay $1.60"));
  expect(await screen.findByText("Payment didn’t start.")).toBeDefined();
  await userEvent.click(await pay("Pay $1.60"));
  await waitFor(() => expect(router.state.location.pathname).toBe("/pay/order-1048"));
  expect(new Set(sent.map(({ key }) => key)).size).toBe(1);
  expect(sent).toHaveLength(2);
});

test("a problem found at Pay is marked on the sale", async () => {
  addItem("item-kaya-toast");
  setQuantity("item-kaya-toast", 3);
  setPromoCode("WELCOME2");
  open();
  const button = await pay("Pay $12.40");
  const message = "This code has reached its limit.";
  server.use(
    http.post("/api/orders", ({ response }) =>
      response(422).json({ error: { code: "PROMO_USED_UP", message } }),
    ),
    http.post("/api/cart/quote", ({ response }) =>
      response(200).json({
        lines: [],
        totals: null,
        problems: [{ code: "PROMO_USED_UP", message, item_id: null }],
      }),
    ),
  );
  await userEvent.click(button);
  expect(await screen.findByText("This sale needs 1 change")).toBeDefined();
  expect(screen.getByText(message)).toBeDefined();
  expect(isDisabled(await pay("Pay"))).toBe(true);
});

test("Clear starts a new sale", async () => {
  addItem("item-kopi-o");
  setDiscount("10");
  open();
  await userEvent.click(await screen.findByRole("button", { name: "Clear" }));
  expect(screen.getByRole("heading", { name: "No items yet" })).toBeDefined();
  expect(readCart().discount).toBe("");
});

test("on a phone, the bar opens the sale and Back returns to the items", async () => {
  const router = open({ wide: false });
  const row = await screen.findByRole("button", { name: /^Kopi O/ });
  expect(screen.queryByRole("link", { name: /^View sale/ })).toBeNull();
  await userEvent.click(row);
  expect(await screen.findByRole("link", { name: "View sale, 1 item $1.60" })).toBeDefined();
  await userEvent.click(screen.getByRole("button", { name: "Add one Kopi O" }));
  await userEvent.click(await screen.findByRole("link", { name: "View sale, 2 items $3.20" }));
  expect(screen.getByRole("heading", { level: 1, name: "Current sale" })).toBeDefined();
  expect(isDisabled(await pay("Pay $3.20"))).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(await screen.findByRole("button", { name: /^Teh tarik/ })).toBeDefined();
  expect(router.state.location.search).toBe("");
});

test("on a phone, taking an item to 0 puts focus back on its row", async () => {
  addItem("item-kopi-o");
  open({ wide: false });
  await userEvent.click(await screen.findByRole("button", { name: "Remove one Kopi O" }));
  expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Kopi O/ }));
  expect(screen.queryByRole("link", { name: /^View sale/ })).toBeNull();
});

test("on a phone, a sale opened from its own address goes back to the items when cleared", async () => {
  addItem("item-kopi-o");
  const router = open({ wide: false, path: "/pos?view=sale" });
  await userEvent.click(await screen.findByRole("button", { name: "Clear" }));
  expect(await screen.findByRole("button", { name: /^Kopi O/ })).toBeDefined();
  expect(router.state.location.search).toBe("");
  expect(readCart().lines).toEqual([]);
});

test("a cashier with nothing to sell is told to ask the owner", async () => {
  sessionStorage.setItem("mock-session", "cashier");
  server.use(http.get("/api/items", ({ response }) => response(200).json([])));
  open();
  expect(await screen.findByText("Ask the shop owner to add items.")).toBeDefined();
  expect(within(screen.getByRole("main")).queryByRole("link")).toBeNull();
});
