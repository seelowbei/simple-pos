import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, expect, test } from "vitest";
import App from "../../App.tsx";
import { changeMe, invitations, sessions } from "../../mocks/handlers/shop.ts";
import { http, notFound } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import { routes } from "../../router.tsx";

afterEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

function open(session: keyof typeof sessions, path = "/") {
  sessionStorage.setItem("mock-session", session);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />);
  return router;
}

const heading = (name: string) => screen.findByRole("heading", { name });
const click = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));

test.each([
  ["owner", "/pos"],
  ["cashier", "/pos"],
  ["invited", "/invitations"],
  ["invited-new", "/invitations"],
  ["no-shop", "/start"],
  ["choose-shop", "/start"],
  ["demo-cashier", "/pos"],
] as const)("the home page of %s is %s", async (session, path) => {
  const router = open(session);
  await waitFor(() => expect(router.state.location.pathname).toBe(path));
});

test.each(["/invitations", "/start"])(
  "%s goes on to Sell without a reason to stay",
  async (path) => {
    const router = open("owner", path);
    await waitFor(() => expect(router.state.location.pathname).toBe("/pos"));
  },
);

test("a person without a shop cannot open a cashier page", async () => {
  const router = open("no-shop", "/pos");
  expect(await heading("You’re not in a shop")).toBeDefined();
  expect(router.state.location.pathname).toBe("/start");
  expect(screen.queryByRole("alert")).toBeNull();
});

test("joining opens Sell in the new shop", async () => {
  const router = open("invited-new");
  expect(await heading("Join Teh House as a cashier?")).toBeDefined();
  expect(screen.queryByRole("button", { name: "Not now" })).toBeNull();
  await click("Join Teh House");
  expect(await screen.findAllByText("Teh House")).not.toHaveLength(0);
  expect(router.state.location.pathname).toBe("/pos");
});

test("declining keeps the other invitations, then goes to the start page", async () => {
  const router = open("invited-new");
  await click("Decline Teh House");
  await waitFor(() => expect(screen.queryByText(/Teh House/)).toBeNull());
  expect(document.activeElement).toBe(await heading("You’re invited"));
  await click("Decline Kopi Corner");
  expect(await heading("You’re not in a shop")).toBeDefined();
  expect(router.state.location.pathname).toBe("/start");
});

test("Not now lasts for every later visit until the next sign-in", async () => {
  const first = open("invited");
  await click("Not now");
  await waitFor(() => expect(first.state.location.pathname).toBe("/pos"));
  await first.navigate("/");
  await waitFor(() => expect(first.state.location.pathname).toBe("/pos"));
  expect(screen.queryByText(/as a cashier/)).toBeNull();
});

test("an invitation that has expired says so, and leads on", async () => {
  server.use(
    http.post("/api/me/invitations/{invitation_id}/accept", ({ response }) => {
      changeMe({ invitations: [] });
      return response(404).json(notFound);
    }),
  );
  const router = open("invited");
  await click("Join Teh House");
  expect((await screen.findByRole("alert")).textContent).toContain("You didn’t join Teh House.");
  expect(await heading("No open invitations")).toBeDefined();
  await click("Continue");
  await waitFor(() => expect(router.state.location.pathname).toBe("/pos"));
});

test("an answer that was not saved can be tried again", async () => {
  server.use(
    http.post(
      "/api/me/invitations/{invitation_id}/accept",
      ({ response }) => response.untyped(HttpResponse.error()),
      { once: true },
    ),
  );
  const router = open("invited");
  await click("Join Teh House");
  expect((await screen.findByRole("alert")).textContent).toContain("Your answer wasn’t saved.");
  expect(screen.getAllByRole("listitem")).toHaveLength(invitations.length);
  await click("Join Teh House");
  await waitFor(() => expect(router.state.location.pathname).toBe("/pos"));
});

test("creating a shop from the start page opens Sell", async () => {
  const router = open("no-shop");
  expect(await screen.findByText("aisha@example.com")).toBeDefined();
  await click("Create your own shop");
  await waitFor(() => expect(router.state.location.pathname).toBe("/pos"));
  expect(await screen.findAllByText("Tiong Lane Cafe")).not.toHaveLength(0);
});

test("a shop that was not created can be tried again", async () => {
  server.use(
    http.post("/api/me/shops", ({ response }) => response.untyped(HttpResponse.error()), {
      once: true,
    }),
  );
  open("no-shop");
  await click("Create your own shop");
  expect((await screen.findByRole("alert")).textContent).toContain("Check your connection");
  expect(screen.getByRole("button", { name: "Create your own shop" })).toBeDefined();
});

test("a person who already has a shop is not offered another", async () => {
  open("choose-shop");
  expect(await heading("Choose a shop")).toBeDefined();
  expect(screen.queryByRole("button", { name: "Create your own shop" })).toBeNull();
});

const cashierOnly = sessions.cashier.shops;

async function openDeletion() {
  await click("Delete account");
  return within(await screen.findByRole("alertdialog", { name: "Delete your account?" }));
}

test.each([
  ["no shops", [], /^Deletes your account for good\./, /^Any shop you worked in keeps/],
  ["another shop", cashierOnly, /takes you out of every shop/, /^You lose access to every shop/],
  [
    "a shop of their own",
    sessions["choose-shop"].shops,
    /^Deletes your own shop/,
    /^This permanently deletes your own shop, items/,
  ],
])(
  "a person with %s can delete their account from the start page",
  async (_, shops, summary, detail) => {
    const bodies: unknown[] = [];
    server.use(
      http.delete("/api/me", async ({ request, response }) => {
        bodies.push(await request.json());
        return response(204).empty();
      }),
    );
    sessionStorage.setItem("mock-session", "no-shop");
    changeMe({ shops });
    const router = open("no-shop");
    expect(await screen.findByText(summary)).toBeDefined();
    const dialog = await openDeletion();
    expect(dialog.getByText(detail)).toBeDefined();
    await userEvent.type(dialog.getByLabelText("Type DELETE to confirm"), "DELETE{Enter}");

    expect(await screen.findByText("Your account was deleted.")).toBeDefined();
    expect(router.state.location.pathname).toBe("/login");
    expect(bodies).toEqual([{ confirm: "DELETE" }]);
    expect(sessionStorage.getItem("mock-me")).toBeNull();
  },
);

test.each([
  ["invited-new", /^Any shop you worked in keeps/],
  ["invited", /^This permanently deletes your own shop, items/],
] as const)("%s can delete their account from the invitations page", async (session, detail) => {
  const router = open(session);
  await heading("You’re invited");
  const dialog = await openDeletion();
  expect(dialog.getByText(detail)).toBeDefined();
  await userEvent.type(dialog.getByLabelText("Type DELETE to confirm"), "DELETE{Enter}");
  expect(await screen.findByText("Your account was deleted.")).toBeDefined();
  expect(router.state.location.pathname).toBe("/login");
});

test("an account that was not deleted stays on the start page and can be tried again", async () => {
  server.use(
    http.delete("/api/me", ({ response }) => response.untyped(HttpResponse.error()), {
      once: true,
    }),
  );
  const router = open("no-shop");
  const dialog = await openDeletion();
  await userEvent.type(dialog.getByLabelText("Type DELETE to confirm"), "DELETE{Enter}");
  expect((await dialog.findByRole("alert")).textContent).toMatch(/^Not deleted\..*connection/);
  expect(router.state.location.pathname).toBe("/start");
  await userEvent.click(dialog.getByRole("button", { name: "Delete account permanently" }));
  expect(await screen.findByText("Your account was deleted.")).toBeDefined();
});

test("signing out works without a shop", async () => {
  const router = open("no-shop");
  await click("Sign out");
  await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
});

test("offers to try again when the person does not load", async () => {
  server.use(
    http.get(
      "/api/me",
      ({ response }) =>
        response.untyped(
          HttpResponse.json(
            { error: { code: "INTERNAL_ERROR", message: "Raw server text" } },
            { status: 500 },
          ),
        ),
      { once: true },
    ),
  );
  open("no-shop");
  expect(await heading("Your account didn’t load")).toBeDefined();
  await click("Try again");
  expect(await heading("You’re not in a shop")).toBeDefined();
});
