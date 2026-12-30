import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { expect, test } from "vitest";
import App from "./App.tsx";
import { http } from "./mocks/http.ts";
import { server } from "./mocks/server.ts";
import { routes } from "./router.tsx";

function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />);
  return router;
}

const topMenu = async () => within(await screen.findByRole("navigation", { name: "Main" }));

test.each([
  ["/pos", "Tiong Lane Cafe"],
  ["/done/order-1047", "$12.85 paid"],
  ["/orders", "Orders"],
  ["/items", "Items"],
  ["/promos", "Promos"],
  ["/reports", "Sales report"],
  ["/settings", "Settings"],
  ["/settings/payments", "Settings"],
  ["/settings/account", "Settings"],
  ["/nothing-here", "We can’t find that page"],
])("%s shows %s with the menus", async (path, title) => {
  open(path);
  expect(await screen.findAllByRole("heading", { level: 1, name: title })).not.toHaveLength(0);
  expect(await (await topMenu()).findAllByRole("link")).toHaveLength(6);
  expect(screen.getByRole("button", { name: "Menu" })).toBeDefined();
});

test("the payment page has Cancel order in place of the phone menu", async () => {
  open("/pay/order-1048");
  expect(await screen.findByRole("button", { name: "Cancel order" })).toBeDefined();
  expect(await (await topMenu()).findAllByRole("link")).toHaveLength(6);
  expect(screen.queryByRole("button", { name: "Menu" })).toBeNull();
});

test.each([
  ["/login", "Simple POS"],
  ["/invoice#token", "Invoice"],
])("%s has no cashier menu", async (path, title) => {
  open(path);
  expect(await screen.findByRole("heading", { level: 1, name: title })).toBeDefined();
  expect(screen.queryByRole("navigation")).toBeNull();
});

test("the home page goes to the sale page", async () => {
  const router = open("/");
  await topMenu();
  expect(router.state.location.pathname).toBe("/pos");
});

test("the menu shows the shop name and opens pages", async () => {
  const router = open("/pos");
  await waitFor(() => expect(screen.getAllByText("Tiong Lane Cafe")).toHaveLength(2));
  await userEvent.click(await (await topMenu()).findByRole("link", { name: "Orders" }));
  expect(await screen.findAllByRole("heading", { level: 1, name: "Orders" })).toHaveLength(2);
  expect(router.state.location.pathname).toBe("/orders");
});

test("the menu still works when the shop does not load", async () => {
  server.use(
    http.get("/api/me", ({ response }) =>
      response.untyped(
        HttpResponse.json(
          { error: { code: "NOT_IMPLEMENTED", message: "Not built yet." } },
          { status: 501 },
        ),
      ),
    ),
  );
  open("/pos");
  await waitFor(() => expect(screen.getAllByText("POS Demo")).toHaveLength(2));
});

test("signing out goes to the login page", async () => {
  const router = open("/pos");
  await userEvent.click((await topMenu()).getByRole("button", { name: "Sign out" }));
  expect(await screen.findByRole("heading", { name: "Simple POS" })).toBeDefined();
  expect(router.state.location.pathname).toBe("/login");
});
