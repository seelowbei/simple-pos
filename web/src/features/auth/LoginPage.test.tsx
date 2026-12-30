import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { expect, test } from "vitest";
import App from "../../App.tsx";
import { answerInvitationsLater, homePath } from "../../lib/shop.ts";
import { demoShop, sessions, signedInTo } from "../../mocks/handlers/shop.ts";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import { routes } from "../../router.tsx";

function open(path = "/login") {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />);
  return router;
}

const tryDemo = async () =>
  userEvent.click(await screen.findByRole("button", { name: "Try it as the owner" }));

test("signs in with Google through the API", async () => {
  open();
  const link = await screen.findByRole("link", { name: "Sign in with Google" });
  expect(link.getAttribute("href")).toBe("/api/auth/google/login");
  expect(await screen.findByText("LOCAL")).toBeDefined();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("asks people using Google to confirm their age and agree to the terms", async () => {
  open();
  const terms = await screen.findByRole("link", { name: "Terms of use" });
  const privacy = screen.getByRole("link", { name: "Privacy policy" });
  expect(terms.closest("p")?.textContent).toBe(
    "By continuing with Google, you confirm that you are 18 or over and agree to the Terms of use and the Privacy policy.",
  );
  expect(terms.getAttribute("href")).toBe("https://cellow.space/pos/terms");
  expect(privacy.getAttribute("href")).toBe("https://cellow.space/pos/privacy");
});

test("staging links to the staging terms and privacy policy", async () => {
  server.use(
    http.get("/api/health", ({ response }) =>
      response(200).json({ status: "ok", environment: "staging" }),
    ),
  );
  open();
  expect(await screen.findByText("STAGING")).toBeDefined();
  expect(screen.getByRole("link", { name: "Terms of use" }).getAttribute("href")).toBe(
    "https://main-staging.cellow.space/pos/terms",
  );
  expect(screen.getByRole("link", { name: "Privacy policy" }).getAttribute("href")).toBe(
    "https://main-staging.cellow.space/pos/privacy",
  );
});

test("the demo opens the sale page and cannot be started twice", async () => {
  let calls = 0;
  server.use(
    http.post("/api/auth/demo", async ({ response }) => {
      calls += 1;
      sessionStorage.setItem("mock-session", "demo");
      await delay(50);
      return response(200).json(signedInTo(demoShop));
    }),
  );
  const router = open();
  await tryDemo();
  await userEvent.click(screen.getByRole("button", { name: "Opening the demo…" }));
  expect(await screen.findAllByText("Demo shop")).not.toHaveLength(0);
  expect(router.state.location.pathname).toBe("/pos");
  expect(calls).toBe(1);
});

test("says what each demo role can do", async () => {
  open();
  expect(
    await screen.findByRole("button", {
      name: "Try it as the owner",
      description: "Sell, manage items and see reports",
    }),
  ).toBeDefined();
  expect(
    screen.getByRole("button", {
      name: "Try it as a cashier",
      description: "Take orders and payments",
    }),
  ).toBeDefined();
});

test("the demo can be tried as a cashier", async () => {
  const router = open();
  await userEvent.click(await screen.findByRole("button", { name: "Try it as a cashier" }));
  const menu = await screen.findByRole("navigation", { name: "Main" });
  await waitFor(() =>
    expect(
      within(menu)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Sell", "Account"]),
  );
  expect(router.state.location.pathname).toBe("/pos");
});

test("signing in asks about invitations again after “Not now”", async () => {
  answerInvitationsLater();
  open();
  const link = await screen.findByRole("link", { name: "Sign in with Google" });
  expect(homePath(sessions.invited)).toBe("/pos");
  link.addEventListener("click", (event) => event.preventDefault());
  await userEvent.click(link);
  expect(homePath(sessions.invited)).toBe("/invitations");
});

test("says when the demo's daily limit is reached", async () => {
  server.use(
    http.post("/api/auth/demo", ({ response }) =>
      response(429).json({ error: { code: "LIMIT_REACHED", message: "Limit reached." } }),
    ),
  );
  open();
  await tryDemo();
  const demo = screen.getByRole("region", { name: "The demo shop" });
  expect((await within(demo).findByRole("alert")).textContent).toContain("today’s limit");
});

test("says when the demo cannot reach the server, and can be tried again", async () => {
  server.use(
    http.post("/api/auth/demo", ({ response }) => response.untyped(HttpResponse.error()), {
      once: true,
    }),
  );
  const router = open();
  await tryDemo();
  expect((await screen.findByRole("alert")).textContent).toContain("Check your connection");
  await tryDemo();
  expect(await screen.findAllByText("Demo shop")).not.toHaveLength(0);
  expect(router.state.location.pathname).toBe("/pos");
});

test("explains a failed Google login", async () => {
  open("/login?error=google");
  expect((await screen.findByRole("alert")).textContent).toContain("Google sign-in didn’t work.");
});
