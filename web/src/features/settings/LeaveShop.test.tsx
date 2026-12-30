import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, expect, test } from "vitest";
import App from "../../App.tsx";
import { addItem, readCart } from "../../lib/cart.ts";
import { changeMe, sessions } from "../../mocks/handlers/shop.ts";
import { http, notFound } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import { routes } from "../../router.tsx";
// Loaded here, so a slow first load on demand does not use up a test's waiting time.
import "../../components/layout/CashierLayout.tsx";
import "./AccountPage.tsx";

afterEach(() => sessionStorage.clear());

function openPage(session: keyof typeof sessions) {
  sessionStorage.setItem("mock-session", session);
  const router = createMemoryRouter(routes, { initialEntries: ["/settings/account"] });
  render(<App router={router} />);
  return router;
}

const click = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));

async function confirm() {
  await click("Leave shop");
  const dialog = within(await screen.findByRole("alertdialog", { name: "Leave Teh House?" }));
  await userEvent.click(dialog.getByRole("button", { name: "Leave shop" }));
}

test("a cashier's account page has no settings tabs", async () => {
  openPage("cashier");
  expect(await screen.findByRole("heading", { name: "Leave shop" })).toBeDefined();
  expect(screen.getAllByRole("heading", { level: 1, name: "Account" })).toHaveLength(2);
  expect(screen.queryByRole("navigation", { name: "Settings" })).toBeNull();
  expect(screen.getByText(/takes you out of every shop/)).toBeDefined();
});

test("an owner cannot leave their own shop", async () => {
  openPage("two-shops");
  expect(await screen.findByRole("button", { name: "Delete account" })).toBeDefined();
  expect(screen.queryByRole("button", { name: "Leave shop" })).toBeNull();
});

test("leaving asks first, clears the sale and does not say that access was lost", async () => {
  addItem("item-kopi-o");
  const router = openPage("cashier");
  await click("Leave shop");
  await click("Stay");
  expect(readCart().lines).toHaveLength(1);

  await confirm();
  expect(await screen.findByRole("heading", { name: "You’re not in a shop" })).toBeDefined();
  expect(router.state.location.pathname).toBe("/start");
  expect(readCart().lines).toEqual([]);
  expect(screen.queryByText(/no longer have access/)).toBeNull();
});

test("leaving offers the person's other shops", async () => {
  openPage("two-shops-cashier");
  expect(await screen.findByText(/Deletes your own shop/)).toBeDefined();
  await confirm();
  expect(await screen.findByRole("heading", { name: "Choose a shop" })).toBeDefined();
  expect(screen.getByRole("button", { name: "Tiong Lane Cafe Your shop" })).toBeDefined();
});

test("a failed leave says so and keeps the dialog open", async () => {
  server.use(
    http.delete("/api/me/shops/{shop_id}", ({ response }) =>
      response.untyped(HttpResponse.error()),
    ),
  );
  openPage("cashier");
  await confirm();
  const dialog = within(screen.getByRole("alertdialog"));
  expect((await dialog.findByRole("alert")).textContent).toContain("You haven’t left.");
});

test("someone removed in the meantime is told so", async () => {
  server.use(
    http.delete("/api/me/shops/{shop_id}", ({ response }) => {
      changeMe({ shop: null, shops: [] });
      return response(404).json(notFound);
    }),
  );
  const router = openPage("cashier");
  await confirm();
  await waitFor(() => expect(router.state.location.pathname).toBe("/start"));
  expect((await screen.findByRole("alert")).textContent).toBe(
    "You no longer have access to Teh House.",
  );
});

test("the demo cashier cannot leave or delete anything", async () => {
  openPage("demo-cashier");
  expect(await screen.findByText("This account can’t be changed.")).toBeDefined();
  const main = within(screen.getByRole("main"));
  expect(main.queryByRole("button")).toBeNull();
});
