import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { expect, test } from "vitest";
import App from "../../App.tsx";
import type { Schemas } from "../../lib/api.ts";
import { shop, signedInTo } from "../../mocks/handlers/shop.ts";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import { routes } from "../../router.tsx";
// Loaded here, so a slow first load on demand does not use up a test's waiting time.
import "../../components/layout/CashierLayout.tsx";
import "./AccountPage.tsx";

function openPage() {
  const router = createMemoryRouter(routes, { initialEntries: ["/settings/account"] });
  render(<App router={router} />);
  return router;
}

const opener = () => screen.findByRole("button", { name: "Delete account" });

async function openDialog() {
  await userEvent.click(await opener());
  return within(await screen.findByRole("alertdialog", { name: "Delete your account?" }));
}

function recordDeletes(answer = () => new HttpResponse(null, { status: 204 })) {
  const bodies: Schemas["AccountDelete"][] = [];
  server.use(
    http.delete("/api/me", async ({ request, response }) => {
      bodies.push(await request.json());
      return response.untyped(answer());
    }),
  );
  return bodies;
}

test("deletes the account after DELETE is typed, and clears the sale", async () => {
  const deletes = recordDeletes();
  sessionStorage.setItem("sale", "gone");
  const router = openPage();
  const dialog = await openDialog();
  await userEvent.type(dialog.getByLabelText("Type DELETE to confirm"), "DELETE{Enter}");

  expect(await screen.findByText("Your account was deleted.")).toBeDefined();
  expect(router.state.location.pathname).toBe("/login");
  expect(deletes).toEqual([{ confirm: "DELETE" }]);
  expect(sessionStorage.getItem("sale")).toBeNull();
});

test("sends nothing until DELETE is typed", async () => {
  const deletes = recordDeletes();
  openPage();
  const dialog = await openDialog();
  const input = dialog.getByLabelText("Type DELETE to confirm");
  await userEvent.type(input, "delete");
  await userEvent.click(dialog.getByRole("button", { name: "Delete account permanently" }));

  expect(dialog.getByText("Type DELETE in capital letters.")).toBeDefined();
  expect(document.activeElement).toBe(input);
  expect(deletes).toEqual([]);
});

test("keeping the account closes the dialog and returns to its button", async () => {
  const deletes = recordDeletes();
  openPage();
  const dialog = await openDialog();
  await userEvent.click(dialog.getByRole("button", { name: "Keep account" }));

  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(document.activeElement).toBe(await opener());
  expect(deletes).toEqual([]);
});

const failure = (code: Schemas["ErrorCode"], status: number) =>
  HttpResponse.json({ error: { code, message: "Raw server text" } }, { status });

test.each([
  ["an open Stripe payment", () => failure("PAYMENTS_PENDING", 409), /payment is still open/],
  ["a server error", () => failure("INTERNAL_ERROR", 500), /Something went wrong on our side/],
  ["no connection", () => HttpResponse.error(), /Check your connection/],
])("says the account was not deleted after %s", async (_name, answer, message) => {
  recordDeletes(answer);
  const router = openPage();
  const dialog = await openDialog();
  await userEvent.type(dialog.getByLabelText("Type DELETE to confirm"), "DELETE{Enter}");

  const alert = await dialog.findByRole("alert");
  expect(alert.textContent).toMatch(/^Not deleted\./);
  expect(alert.textContent).toMatch(message);
  expect(router.state.location.pathname).toBe("/settings/account");
});

test("offers to try again when the account does not load", async () => {
  server.use(
    http.get("/api/me", ({ response }) => response.untyped(failure("INTERNAL_ERROR", 500)), {
      once: true,
    }),
  );
  openPage();
  expect(await screen.findByText("Your account didn’t load")).toBeDefined();
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await opener()).toBeDefined();
});

test("the demo shop has no delete option", async () => {
  server.use(
    http.get("/api/me", ({ response }) =>
      response(200).json(signedInTo({ ...shop, is_demo: true })),
    ),
  );
  openPage();
  await screen.findByText("This account can’t be changed.");
  expect(screen.queryByRole("heading", { name: "Delete account" })).toBeNull();
});
