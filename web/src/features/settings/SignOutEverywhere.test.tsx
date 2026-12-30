import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, expect, test } from "vitest";
import App from "../../App.tsx";
import type { Schemas } from "../../lib/api.ts";
import type { sessions } from "../../mocks/handlers/shop.ts";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import { routes } from "../../router.tsx";
// Loaded here, so a slow first load on demand does not use up a test's waiting time.
import "../../components/layout/CashierLayout.tsx";
import "./AccountPage.tsx";

afterEach(() => sessionStorage.clear());

function openPage(session: keyof typeof sessions = "owner") {
  sessionStorage.setItem("mock-session", session);
  sessionStorage.setItem("sale", "current");
  const router = createMemoryRouter(routes, { initialEntries: ["/settings/account"] });
  render(<App router={router} />);
  return router;
}

const press = async () =>
  userEvent.click(await screen.findByRole("button", { name: "Sign out everywhere" }));

const answerWith = (answer: () => Response) =>
  server.use(
    http.post("/api/auth/logout-everywhere", ({ response }) => response.untyped(answer())),
  );

const failure = (code: Schemas["ErrorCode"], status: number) =>
  HttpResponse.json({ error: { code, message: "Raw server text" } }, { status });

test.each(["owner", "cashier"] as const)(
  "signs the %s out, clears the sale and says so on the login page",
  async (session) => {
    let calls = 0;
    answerWith(() => {
      calls += 1;
      return new HttpResponse(null, { status: 204 });
    });
    const router = openPage(session);
    expect(await screen.findByText(/on every device, including this one/)).toBeDefined();
    await press();

    expect(await screen.findByText("You’re signed out on every device.")).toBeDefined();
    expect(router.state.location.pathname).toBe("/login");
    expect(sessionStorage.getItem("sale")).toBeNull();
    expect(calls).toBe(1);
  },
);

test.each([
  ["a server error", () => failure("INTERNAL_ERROR", 500), /Something went wrong on our side/],
  ["no connection", () => HttpResponse.error(), /Check your connection/],
])("says the person is not signed out after %s", async (_name, answer, message) => {
  answerWith(answer);
  const router = openPage();
  await press();

  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toMatch(/^Not signed out\./);
  expect(alert.textContent).toMatch(message);
  expect(router.state.location.pathname).toBe("/settings/account");
  expect(sessionStorage.getItem("sale")).toBe("current");
});

test("does not claim every device is signed out when this session had already ended", async () => {
  answerWith(() => failure("NOT_SIGNED_IN", 401));
  const router = openPage();
  await press();

  await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  expect((await screen.findByRole("alert")).textContent).toContain("You’ve been signed out.");
  expect(screen.queryByText(/on every device/)).toBeNull();
});

test.each(["demo", "demo-cashier"] as const)("the %s session does not show it", async (session) => {
  openPage(session);
  await screen.findByText("This account can’t be changed.");
  expect(screen.queryByRole("heading", { name: "Sign out everywhere" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Sign out everywhere" })).toBeNull();
});
