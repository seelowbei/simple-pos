import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { beforeEach, expect, test } from "vitest";
import App from "../../App.tsx";
import type { Schemas } from "../../lib/api.ts";
import { paymentSettings } from "../../mocks/handlers/settings.ts";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import { routes } from "../../router.tsx";
// Loaded here, so a slow first load on demand does not use up a test's waiting time.
import "../../components/layout/CashierLayout.tsx";
import "./PaymentSettingsPage.tsx";

beforeEach(() => {
  sessionStorage.clear();
});

const openPage = () =>
  render(<App router={createMemoryRouter(routes, { initialEntries: ["/settings/payments"] })} />);

const answerWith = (settings: Partial<Schemas["PaymentSettingsOut"]>) =>
  server.use(
    http.get("/api/settings/payments", ({ response }) =>
      response(200).json({ ...paymentSettings, ...settings }),
    ),
  );

const failure = (code: Schemas["ErrorCode"], status: number) =>
  HttpResponse.json({ error: { code, message: "Raw server text" } }, { status });

const button = (name: string) => screen.findByRole("button", { name });
const field = (label: string) => screen.findByLabelText<HTMLInputElement>(label);
const preview = async () => within(await screen.findByRole("region", { name: "QR preview" }));
const ownNumber = () => field("This is my own mobile number or UEN");

async function retype(label: string, text: string) {
  const input = await field(label);
  await userEvent.clear(input);
  if (text) await userEvent.type(input, text);
}

function recordSaves() {
  const saves: Schemas["PayNowDetailsIn"][] = [];
  server.use(
    http.put("/api/settings/paynow", async ({ request, response }) => {
      const { type, value, display_name, is_own_number } = await request.json();
      saves.push({ type, value, display_name, is_own_number });
      return response(200).json({
        ...paymentSettings,
        paynow: { type, value, display_name, preview_qr_data: "Mock QR 2: do not pay" },
      });
    }),
  );
  return saves;
}

test("shows a loading state, then the saved details and the QR", async () => {
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  server.use(
    http.get("/api/settings/payments", async ({ response }) => {
      await answered;
      return response(200).json(paymentSettings);
    }),
  );
  openPage();
  expect(await screen.findByText("Loading")).toBeDefined();
  answer();
  expect((await field("UEN")).value).toBe("00000000X");
  expect((await field("Pay to")).value).toBe("uen");
  expect((await field("Display name")).value).toBe("TIONG LANE CAFE");
  expect((await ownNumber()).checked).toBe(false);
  expect(
    await (await preview()).findByRole("img", { name: "Preview of the shop’s own PayNow QR" }),
  ).toBeDefined();
  expect(screen.queryByText("Demo: do not pay")).toBeNull();
  expect(screen.getByRole("link", { name: "Payments" }).getAttribute("aria-current")).toBe("page");
});

test("saves PayNow details and shows the QR from the answer", async () => {
  const saves = recordSaves();
  answerWith({ paynow: null });
  openPage();
  expect((await preview()).getByText(/Save your PayNow details/)).toBeDefined();

  await userEvent.selectOptions(await field("Pay to"), "Mobile number");
  await retype("Mobile number", "0000 0000");
  await retype("Display name", " KOPI CORNER ");
  await userEvent.click(await ownNumber());
  await userEvent.click(await button("Save PayNow details"));

  expect(await screen.findByText("PayNow details saved.")).toBeDefined();
  expect(saves).toEqual([
    {
      type: "mobile",
      value: "+6500000000",
      display_name: "KOPI CORNER",
      is_own_number: true,
    },
  ]);
  expect((await field("Mobile number")).value).toBe("+6500000000");
  expect(await (await preview()).findByRole("img")).toBeDefined();

  await retype("Display name", "ANOTHER");
  expect(screen.queryByText("PayNow details saved.")).toBeNull();
  expect((await preview()).getByText(/Save your changes to update it/)).toBeDefined();
});

test("explains each problem under its field and sends nothing", async () => {
  const saves = recordSaves();
  openPage();
  await retype("UEN", "123");
  await retype("Display name", "");
  await userEvent.click(await button("Save PayNow details"));

  expect(screen.getByRole("alert").textContent).toBe("Not saved. Fix the 3 fields below.");
  const number = screen.getByRole("textbox", { name: "UEN", description: /9 to 13 letters/ });
  await waitFor(() => expect(document.activeElement).toBe(number));
  const tick = screen.getByRole("checkbox", { description: /Tick this to confirm/ });
  expect(tick.getAttribute("aria-invalid")).toBe("true");
  expect(saves).toEqual([]);

  await retype("UEN", "00000000X");
  await retype("Display name", "KOPI");
  await userEvent.click(tick);
  expect(screen.queryByRole("alert")).toBeNull();
  await userEvent.click(await button("Save PayNow details"));
  expect(await screen.findByText("PayNow details saved.")).toBeDefined();
});

test("says which characters a display name can have, and saves once it is fixed", async () => {
  const saves = recordSaves();
  openPage();
  await retype("Display name", "Café Kopi");
  await userEvent.click(await ownNumber());
  await userEvent.click(await button("Save PayNow details"));

  expect(screen.getByRole("alert").textContent).toBe("Not saved. Fix the field below.");
  const name = screen.getByRole("textbox", {
    name: "Display name",
    description: /plain English letters, numbers and symbols/,
  });
  expect(name.getAttribute("aria-invalid")).toBe("true");
  expect(screen.getByText(/plain English letters/).closest("[aria-live=polite]")).not.toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(name));
  expect(saves).toEqual([]);

  await retype("Display name", "Cafe Kopi & Co.");
  expect(screen.queryByRole("alert")).toBeNull();
  await userEvent.click(await button("Save PayNow details"));
  expect(await screen.findByText("PayNow details saved.")).toBeDefined();
  expect(saves.map(({ display_name }) => display_name)).toEqual(["Cafe Kopi & Co."]);
});

test("changing the type asks for the new number and a new confirmation", async () => {
  openPage();
  await userEvent.click(await ownNumber());
  await userEvent.selectOptions(await field("Pay to"), "Mobile number");
  expect((await field("Mobile number")).value).toBe("");
  expect((await ownNumber()).checked).toBe(false);
  await userEvent.selectOptions(await field("Pay to"), "UEN");
  expect((await field("UEN")).value).toBe("00000000X");
});

test.each([
  ["a server error", () => failure("INTERNAL_ERROR", 500), /Something went wrong on our side/],
  ["a refused value", () => failure("VALIDATION", 422), /Check the fields/],
  ["the demo lock", () => failure("DEMO_LOCKED", 403), /demo shop’s settings/],
  ["no connection", () => HttpResponse.error(), /Check your connection/],
])("keeps what was typed after %s", async (_name, answer, message) => {
  server.use(http.put("/api/settings/paynow", ({ response }) => response.untyped(answer())));
  openPage();
  await retype("Display name", "KOPI CORNER");
  await userEvent.click(await ownNumber());
  await userEvent.click(await button("Save PayNow details"));

  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toMatch(/^Not saved\./);
  expect(alert.textContent).toMatch(message);
  expect(alert.textContent).not.toContain("Raw server text");
  await waitFor(() => expect(document.activeElement?.contains(alert)).toBe(true));
  expect((await field("Display name")).value).toBe("KOPI CORNER");
});

test.each([
  ["/api/settings/payments", "Payment settings didn’t load"],
  ["/api/me", "Your shop didn’t load"],
] as const)("offers to try again when %s does not load", async (path, title) => {
  server.use(
    http.get(path, ({ response }) => response.untyped(failure("INTERNAL_ERROR", 500)), {
      once: true,
    }),
  );
  openPage();
  expect(await screen.findByRole("heading", { name: title })).toBeDefined();
  await userEvent.click(await button("Try again"));
  expect((await field("UEN")).value).toBe("00000000X");
});

test("is read-only for the demo shop", async () => {
  sessionStorage.setItem("mock-session", "demo");
  openPage();
  expect(await screen.findByText("These settings can’t be changed.")).toBeDefined();
  for (const label of ["Pay to", "UEN", "Display name"]) {
    expect((await field(label)).matches(":disabled")).toBe(true);
  }
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.queryByRole("button", { name: /Save/ })).toBeNull();
  expect((await preview()).getByText("Demo: do not pay")).toBeDefined();
});

test.each(["demo", "own"])("has no Stripe settings for the %s shop", async (session) => {
  sessionStorage.setItem("mock-session", session);
  openPage();
  await field("UEN");
  expect(screen.queryByText(/Stripe/)).toBeNull();
});
