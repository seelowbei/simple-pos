import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import App from "./App.tsx";
import { routes } from "./router.tsx";

vi.mock("./features/orders/OrdersPage.tsx", () => {
  throw new TypeError("Failed to fetch dynamically imported module");
});
vi.mock("./features/reports/ReportsPage.tsx", () => ({
  default: () => {
    throw new Error("Crashed");
  },
}));
vi.mock("./features/invoice/InvoicePage.tsx", () => {
  throw new TypeError("Failed to fetch dynamically imported module");
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />);
  return router;
}

const pageError = () => screen.findByRole("heading", { name: "This page didn’t open" });

test.each([
  ["did not load", "/orders"],
  ["crashed", "/reports"],
])("a cashier page that %s keeps the menus", async (_, path) => {
  open(path);
  expect(await pageError()).toBeDefined();
  expect(screen.getByRole("button", { name: "Try again" })).toBeDefined();
  expect(screen.getByRole("button", { name: "Menu" })).toBeDefined();

  await userEvent.click(await screen.findByRole("link", { name: "Promos" }));
  expect(await screen.findAllByRole("heading", { name: "Promos" })).not.toHaveLength(0);
  expect(screen.queryByRole("alert")).toBeNull();
});

test("an invoice that did not load shows the error without the cashier menus", async () => {
  open("/invoice#token");
  expect(await pageError()).toBeDefined();
  expect(screen.getByRole("button", { name: "Try again" })).toBeDefined();
  expect(screen.queryByRole("navigation")).toBeNull();
});

test("an unknown address links to the sale page", async () => {
  const router = open("/nothing-here");
  await userEvent.click(await screen.findByRole("link", { name: "Go to Sell" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/pos"));
});
