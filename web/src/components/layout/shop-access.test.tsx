import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test } from "vitest";
import App from "../../App.tsx";
import { addItem, readCart } from "../../lib/cart.ts";
import { changeMe, otherShop, sessions, shop } from "../../mocks/handlers/shop.ts";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import { routes } from "../../router.tsx";

let calls: string[];

beforeEach(() => {
  calls = [];
  server.events.on("request:start", ({ request }) => {
    calls.push(`${request.method} ${new URL(request.url).pathname}`);
  });
});

afterEach(() => {
  server.events.removeAllListeners();
  sessionStorage.clear();
});

function open(session: keyof typeof sessions, path = "/pos") {
  sessionStorage.setItem("mock-session", session);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />);
  return router;
}

const menu = async () => within(await screen.findByRole("navigation", { name: "Main" }));
const switcher = (name: string) => screen.findByRole("button", { name: `${name}, switch shop` });
const noShop = { error: { code: "NO_SHOP", message: "You do not have access." } } as const;
const ownerOnly = { error: { code: "OWNER_ONLY", message: "Only the shop owner." } } as const;

test("a cashier's menu has only Sell and Account", async () => {
  open("cashier");
  await screen.findAllByText("Teh House");
  const links = (await menu()).getAllByRole("link");
  expect(links.map((link) => link.textContent)).toEqual(["Sell", "Account"]);
  expect((await menu()).getByRole("button", { name: "Sign out" })).toBeDefined();
});

test.each([
  "/orders",
  "/items",
  "/promos",
  "/reports",
  "/settings",
  "/settings/payments",
  "/settings/team",
])("a cashier who opens %s goes to Sell, and nothing is asked for it", async (path) => {
  const router = open("cashier", path);
  await waitFor(() => expect(router.state.location.pathname).toBe("/pos"));
  await screen.findByRole("button", { name: /^Kopi O/ });
  expect(new Set(calls)).toEqual(new Set(["GET /api/me", "GET /api/health", "GET /api/items"]));
});

test("switching shop clears the sale and all loaded data, and opens Sell", async () => {
  addItem("item-kopi-o");
  const router = open("two-shops", "/orders");
  await userEvent.click(await switcher("Tiong Lane Cafe"));
  const current = await screen.findByRole("menuitemradio", { name: /Tiong Lane Cafe Your shop/ });
  expect(current.getAttribute("aria-checked")).toBe("true");
  calls = [];
  await userEvent.click(screen.getByRole("menuitemradio", { name: /Teh House Cashier/ }));

  expect(await switcher("Teh House")).toBeDefined();
  await waitFor(() => expect(router.state.location.pathname).toBe("/pos"));
  await waitFor(() => expect(readCart().lines).toEqual([]));
  await waitFor(() => expect(calls.filter((call) => call === "GET /api/items")).not.toEqual([]));
  expect(router.state.location.state).toBeNull();
  expect((await menu()).queryByRole("link", { name: "Orders" })).toBeNull();
});

test("a switch that fails keeps the shop and the sale", async () => {
  server.use(http.put("/api/me/shop", ({ response }) => response.untyped(HttpResponse.error())));
  addItem("item-kopi-o");
  open("two-shops");
  await userEvent.click(await switcher("Tiong Lane Cafe"));
  await userEvent.click(await screen.findByRole("menuitemradio", { name: /Teh House/ }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "You’re still in Tiong Lane Cafe.",
  );
  expect(readCart().lines).toHaveLength(1);
});

test("the phone menu switches shop too, and closes", async () => {
  open("two-shops");
  await switcher("Tiong Lane Cafe");
  await userEvent.click(screen.getByRole("button", { name: "Menu" }));
  const dialog = within(screen.getByRole("dialog", { name: "Tiong Lane Cafe" }));
  await userEvent.click(dialog.getByRole("button", { name: "Tiong Lane Cafe, switch shop" }));
  await userEvent.click(await screen.findByRole("menuitemradio", { name: /Teh House/ }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(await switcher("Teh House")).toBeDefined();
});

test("a person with one shop has no switcher", async () => {
  open("owner");
  await screen.findAllByText("Tiong Lane Cafe");
  expect(screen.queryByRole("button", { name: /switch shop/ })).toBeNull();
});

test("a tab follows a switch made in another tab when it gets focus", async () => {
  addItem("item-kopi-o");
  const router = open("two-shops", "/orders");
  await screen.findByRole("table");
  changeMe({ shop: otherShop });
  calls = [];
  window.dispatchEvent(new Event("focus"));

  expect(await switcher("Teh House")).toBeDefined();
  await waitFor(() => expect(router.state.location.pathname).toBe("/pos"));
  await waitFor(() => expect(readCart().lines).toEqual([]));
  await screen.findByRole("button", { name: /^Kopi O/ });
  expect(calls.filter((call) => call.startsWith("GET /api/orders"))).toEqual([]);
});

test("focus alone keeps the sale", async () => {
  addItem("item-kopi-o");
  open("two-shops");
  await switcher("Tiong Lane Cafe");
  window.dispatchEvent(new Event("focus"));
  await waitFor(() => expect(calls.filter((call) => call === "GET /api/me")).toHaveLength(2));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(readCart().lines).toHaveLength(1);
});

test("an OWNER_ONLY answer means another tab switched shop", async () => {
  const router = open("two-shops");
  await switcher("Tiong Lane Cafe");
  changeMe({ shop: otherShop });
  server.use(http.get("/api/orders", ({ response }) => response(403).json(ownerOnly)));
  await router.navigate("/orders");
  await waitFor(() => expect(router.state.location.pathname).toBe("/pos"));
  expect(await switcher("Teh House")).toBeDefined();
});

test("a sale from another shop is not kept after signing in again", async () => {
  sessionStorage.setItem("simple-pos.shop", JSON.stringify({ id: "shop-9", name: null }));
  addItem("item-of-another-shop");
  open("owner");
  await screen.findAllByText("Tiong Lane Cafe");
  await waitFor(() => expect(readCart().lines).toEqual([]));
  expect(await screen.findByRole("button", { name: /^Kopi O/ })).toBeDefined();
});

test("a removed cashier is told so, and gets the start page", async () => {
  const router = open("cashier");
  await screen.findAllByText("Teh House");
  await screen.findByRole("button", { name: /^Kopi O/ });
  changeMe({ shop: null, shops: [] });
  server.use(http.post("/api/cart/quote", ({ response }) => response(403).json(noShop)));
  await userEvent.click(screen.getByRole("button", { name: /^Kopi O/ }));

  expect(await screen.findByRole("heading", { name: "You’re not in a shop" })).toBeDefined();
  expect(screen.getByRole("alert").textContent).toBe("You no longer have access to Teh House.");
  expect(router.state.location.pathname).toBe("/start");
  expect(readCart().lines).toEqual([]);
});

test("a removed cashier with other shops is offered them", async () => {
  const router = open("two-shops-cashier");
  await switcher("Teh House");
  changeMe({ shop: null, shops: sessions.owner.shops });
  window.dispatchEvent(new Event("focus"));

  expect(await screen.findByRole("heading", { name: "Choose a shop" })).toBeDefined();
  expect(screen.getByRole("alert").textContent).toBe("You no longer have access to Teh House.");
  await userEvent.click(screen.getByRole("button", { name: `${shop.shop_name} Your shop` }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/pos"));
  expect(await screen.findAllByText(shop.shop_name)).not.toHaveLength(0);
  expect(screen.queryByRole("alert")).toBeNull();
});
