import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { createMemoryRouter, type RouteObject } from "react-router";
import { expect, test } from "vitest";
import App from "../../App.tsx";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import { routes } from "../../router.tsx";
import CashierLayout from "./CashierLayout.tsx";
import OwnerPages from "./OwnerPages.tsx";
import PersonLayout from "./PersonLayout.tsx";

const notSignedIn = { error: { code: "NOT_SIGNED_IN", message: "Sign in first." } } as const;
const meSignedOut = http.get("/api/me", ({ response }) => response(401).json(notSignedIn));

function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />);
  return router;
}

const menuButton = async (name: string) =>
  within(await screen.findByRole("navigation", { name: "Main" })).getByRole("button", { name });

test.each(["/", "/orders"])("a first visit to %s goes to login without a warning", async (path) => {
  server.use(meSignedOut);
  const router = open(path);
  expect(await screen.findByRole("heading", { name: "Simple POS" })).toBeDefined();
  expect(router.state.location.pathname).toBe("/login");
  expect(screen.queryByText(/signed out/)).toBeNull();
});

test.each<[string, RouteObject]>([
  [
    "/orders",
    { element: <CashierLayout />, children: [{ element: <OwnerPages />, path: "/orders" }] },
  ],
  ["/", { element: <PersonLayout />, path: "/" }],
])("shows no error at %s while the login page is still loading", async (path, layout) => {
  server.use(meSignedOut);
  const router = createMemoryRouter(
    [layout, { path: "/login", lazy: () => new Promise<never>(() => {}) }],
    { initialEntries: [path] },
  );
  render(<App router={router} />);
  await waitFor(() => expect(router.state.navigation.location?.pathname).toBe("/login"));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.queryByText(/didn’t load/)).toBeNull();
  expect(screen.getByRole("status")).toBeDefined();
});

test("a session that ends goes to login, says so, and keeps the sale", async () => {
  sessionStorage.setItem("sale", "kept");
  const router = open("/pos");
  await screen.findAllByText("Tiong Lane Cafe");
  server.use(meSignedOut);
  await router.navigate("/orders");
  expect((await screen.findByRole("alert")).textContent).toContain("You’ve been signed out.");
  expect(router.state.location.pathname).toBe("/login");
  expect(sessionStorage.getItem("sale")).toBe("kept");
});

test("other errors stay on the page", async () => {
  server.use(http.get("/api/me", ({ response }) => response.untyped(HttpResponse.error())));
  const router = open("/pos");
  await menuButton("Sign out");
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(router.state.location.pathname).toBe("/pos");
});

test("the invoice page needs no session", async () => {
  server.use(meSignedOut);
  const router = open("/invoice#token");
  expect(await screen.findByRole("heading", { name: "Invoice" })).toBeDefined();
  expect(router.state.location.pathname).toBe("/invoice");
});

test("signing out clears the sale and shows no warning, even if the session had ended", async () => {
  sessionStorage.setItem("sale", "gone");
  const router = open("/pos");
  await screen.findAllByText("Tiong Lane Cafe");
  server.use(http.post("/api/auth/logout", ({ response }) => response(401).json(notSignedIn)));
  await userEvent.click(await menuButton("Sign out"));
  await screen.findByRole("heading", { name: "Simple POS" });
  expect(router.state.location.pathname).toBe("/login");
  expect(screen.queryByText(/signed out/)).toBeNull();
  expect(sessionStorage.getItem("sale")).toBeNull();
});

test("a failed sign-out keeps the session and says so until the next page", async () => {
  server.use(
    http.post("/api/auth/logout", ({ response }) => response.untyped(HttpResponse.error())),
  );
  const router = open("/pos");
  await userEvent.click(await menuButton("Sign out"));
  expect((await screen.findByRole("alert")).textContent).toContain("You’re still signed in.");
  expect(router.state.location.pathname).toBe("/pos");
  await router.navigate("/orders");
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});
