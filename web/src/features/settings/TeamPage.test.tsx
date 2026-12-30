import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, expect, test } from "vitest";
import App from "../../App.tsx";
import type { Schemas } from "../../lib/api.ts";
import { team } from "../../mocks/handlers/team.ts";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import { routes } from "../../router.tsx";
// Loaded here, so a slow first load on demand does not use up a test's waiting time.
import "../../components/layout/CashierLayout.tsx";
import "./TeamPage.tsx";

afterEach(() => sessionStorage.clear());

function openPage(session = "owner") {
  sessionStorage.setItem("mock-session", session);
  render(<App router={createMemoryRouter(routes, { initialEntries: ["/settings/team"] })} />);
}

const failure = (code: Schemas["ErrorCode"], status: number, message = "Raw server text") =>
  HttpResponse.json({ error: { code, message } }, { status });

/** Serves a team that changes, as the real API does. */
function serveTeam() {
  const now = structuredClone(team);
  server.use(http.get("/api/team", ({ response }) => response(200).json(now)));
  return now;
}

const address = () => screen.findByLabelText<HTMLInputElement>("Google email address");
const click = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));
const row = async (email: string) => {
  const rows = await screen.findAllByRole("listitem");
  return within(rows.find((item) => item.textContent.includes(email))!);
};

async function invite(email: string) {
  await userEvent.type(await address(), email);
  await click("Invite cashier");
}

test("lists members and invitations, and the owner cannot be removed", async () => {
  openPage();
  expect((await row("owner@example.com")).getByText("Owner, joined 5 Jan 2026")).toBeDefined();
  expect((await row("owner@example.com")).queryByRole("button")).toBeNull();
  expect((await row("aisha@example.com")).getByText("Cashier, joined 2 Feb 2026")).toBeDefined();
  expect((await row("priya@example.com")).getByText(/^Sent .*, expires /)).toBeDefined();
  const expired = await row("wei.ming@example.com");
  expect(expired.getByText("Expired")).toBeDefined();
  expect(expired.getByRole("button", { name: "Send again to wei.ming@example.com" })).toBeDefined();
});

test("invites a cashier and shows the new invitation", async () => {
  const now = serveTeam();
  const sent: string[] = [];
  server.use(
    http.post("/api/team/invitations", async ({ request, response }) => {
      const { email } = await request.json();
      sent.push(email);
      const invitation = { ...now.invitations[0]!, id: "invitation-3", email };
      now.invitations.push(invitation);
      return response(201).json({ ...invitation, email_sent: true });
    }),
  );
  openPage();
  await invite(" nadia@example.com ");
  expect(await screen.findByText("Invitation sent to nadia@example.com.")).toBeDefined();
  expect(sent).toEqual(["nadia@example.com"]);
  expect((await address()).value).toBe("");
  expect(await screen.findByText("nadia@example.com")).toBeDefined();
});

test("asks the owner to tell the person when the email was not sent", async () => {
  server.use(
    http.post("/api/team/invitations", ({ response }) =>
      response(201).json({
        ...team.invitations[0]!,
        email: "nadia@example.com",
        email_sent: false,
      }),
    ),
  );
  openPage();
  await invite("nadia@example.com");
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain(
    "nadia@example.com is invited, but the email wasn’t sent. Ask them to open http://localhost",
  );
});

test("an address that is not one is not sent", async () => {
  openPage();
  await invite("nadia");
  expect(await screen.findByText(/^Enter an email address/)).toBeDefined();
  expect(document.activeElement).toBe(await address());
});

test("a refused address is explained under the field and kept", async () => {
  const message = "This address already has an invitation. Send it again instead.";
  server.use(
    http.post("/api/team/invitations", ({ response }) =>
      response.untyped(failure("VALIDATION", 422, message)),
    ),
  );
  openPage();
  await invite("priya@example.com");
  expect(await screen.findByText(message)).toBeDefined();
  expect((await address()).getAttribute("aria-invalid")).toBe("true");
  expect((await address()).value).toBe("priya@example.com");
  await userEvent.type(await address(), "x");
  expect(screen.queryByText(message)).toBeNull();
});

test.each([
  ["a limit", () => failure("LIMIT_REACHED", 429, "Try again tomorrow."), /Try again tomorrow\./],
  ["no connection", () => HttpResponse.error(), /Check your connection/],
  ["a server error", () => failure("INTERNAL_ERROR", 500), /Something went wrong on our side/],
])("explains %s when inviting and sending again", async (_, answer, message) => {
  server.use(
    http.post("/api/team/invitations", ({ response }) => response.untyped(answer())),
    http.post("/api/team/invitations/{invitation_id}/resend", ({ response }) =>
      response.untyped(answer()),
    ),
  );
  openPage();
  await invite("nadia@example.com");
  const first = await screen.findByRole("alert");
  expect(first.textContent).toMatch(/^Not invited\./);
  expect(first.textContent).toMatch(message);
  expect(first.textContent).not.toContain("Raw server text");

  await click("Send again to priya@example.com");
  expect(await screen.findByText("The invitation wasn’t sent again.")).toBeDefined();
});

test("sends an expired invitation again", async () => {
  const now = serveTeam();
  server.use(
    http.post("/api/team/invitations/{invitation_id}/resend", ({ params, response }) => {
      const invitation = now.invitations.find(({ id }) => id === params.invitation_id)!;
      invitation.expires_at = new Date(Date.now() + 7 * 86_400_000).toISOString();
      return response(200).json({ ...invitation, email_sent: true });
    }),
  );
  openPage();
  expect(await screen.findByText("Expired")).toBeDefined();
  await click("Send again to wei.ming@example.com");
  expect(await screen.findByText("Invitation sent to wei.ming@example.com.")).toBeDefined();
  await waitFor(() => expect(screen.queryByText("Expired")).toBeNull());
});

test("removing a cashier asks first", async () => {
  const now = serveTeam();
  const removed: string[] = [];
  server.use(
    http.delete("/api/team/members/{user_id}", ({ params, response }) => {
      removed.push(params.user_id);
      now.members.pop();
      return response(204).empty();
    }),
  );
  openPage();
  await click("Remove aisha@example.com");
  const dialog = within(
    await screen.findByRole("alertdialog", { name: "Remove aisha@example.com?" }),
  );
  expect(dialog.getByText("Their access ends at once. Past orders are kept.")).toBeDefined();
  await userEvent.click(dialog.getByRole("button", { name: "Keep cashier" }));
  expect(removed).toEqual([]);
  await waitFor(() =>
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove aisha@example.com"),
  );

  await click("Remove aisha@example.com");
  await click("Remove cashier");
  expect(await screen.findByText("aisha@example.com was removed.")).toBeDefined();
  expect(removed).toEqual(["user-2"]);
  await waitFor(() => expect(screen.queryByText(/^Cashier, joined/)).toBeNull());
});

test("cancelling an invitation asks first", async () => {
  const now = serveTeam();
  server.use(
    http.delete("/api/team/invitations/{invitation_id}", ({ params, response }) => {
      now.invitations = now.invitations.filter(({ id }) => id !== params.invitation_id);
      return response(204).empty();
    }),
  );
  openPage();
  await click("Cancel the invitation to priya@example.com");
  await click("Cancel invitation");
  expect(
    await screen.findByText("The invitation to priya@example.com was cancelled."),
  ).toBeDefined();
  await waitFor(() => expect(screen.queryByText("priya@example.com")).toBeNull());
});

test("someone who has already gone is explained, and the list is read again", async () => {
  const now = serveTeam();
  server.use(
    http.delete("/api/team/members/{user_id}", ({ response }) => {
      now.members.pop();
      return response.untyped(failure("NOT_FOUND", 404));
    }),
  );
  openPage();
  await click("Remove aisha@example.com");
  await click("Remove cashier");
  expect((await screen.findByRole("alert")).textContent).toContain(
    "aisha@example.com wasn’t removed.",
  );
  await waitFor(() => expect(screen.queryByText(/^Cashier, joined/)).toBeNull());
});

test("says when nobody is waiting to join", async () => {
  serveTeam().invitations = [];
  openPage();
  expect(await screen.findByText("Nobody is waiting to join.")).toBeDefined();
});

test("offers to try again when the team does not load", async () => {
  server.use(
    http.get("/api/team", ({ response }) => response.untyped(failure("INTERNAL_ERROR", 500)), {
      once: true,
    }),
  );
  openPage();
  expect(await screen.findByText("Your team didn’t load")).toBeDefined();
  await click("Try again");
  expect(await address()).toBeDefined();
});

test("every control is off in the demo shop", async () => {
  openPage("demo");
  expect(await screen.findByText("This team can’t be changed.")).toBeDefined();
  expect((await address()).disabled).toBe(true);
  const main = within(screen.getByRole("main"));
  const buttons = main.getAllByRole<HTMLButtonElement>("button");
  expect(buttons).toHaveLength(6);
  for (const button of buttons) expect(button.disabled).toBe(true);
});
