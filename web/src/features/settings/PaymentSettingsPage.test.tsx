import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { beforeEach, expect, test, vi } from "vitest";
import App from "../../App.tsx";
import type { Schemas } from "../../lib/api.ts";
import { paymentSettings } from "../../mocks/handlers/settings.ts";
import { demoShop } from "../../mocks/handlers/shop.ts";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import { routes } from "../../router.tsx";
import { leaveApp } from "./leave-app.ts";
// Loaded here, so a slow first load on demand does not use up a test's waiting time.
import "../../components/layout/CashierLayout.tsx";
import "./PaymentSettingsPage.tsx";

vi.mock("./leave-app.ts", () => ({ leaveApp: vi.fn() }));

beforeEach(() => {
  vi.mocked(leaveApp).mockClear();
  sessionStorage.clear();
});

type Status = Schemas["PaymentSettingsOut"]["stripe_status"];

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
const stripe = async () => within(await screen.findByRole("region", { name: "Stripe PayNow" }));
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

test("shows a loading state, then the saved details and the QR with its warning", async () => {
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
  expect((await preview()).getByText("Demo: do not pay")).toBeDefined();
  expect(screen.getByRole("link", { name: "Payments" }).getAttribute("aria-current")).toBe("page");
});

test.each<[Status, string, string[]]>([
  ["not_connected", "Not connected", ["Connect Stripe"]],
  ["incomplete", "Setup not finished", ["Continue setup", "Disconnect Stripe"]],
  ["under_review", "Under review", ["Disconnect Stripe"]],
  ["ready", "Ready", ["Disconnect Stripe"]],
])("the Stripe status %s shows %s and its buttons", async (stripe_status, badge, buttons) => {
  answerWith({ stripe_status });
  openPage();
  const section = await stripe();
  expect(section.getByText(badge)).toBeDefined();
  expect(section.getAllByRole("button").map(({ textContent }) => textContent)).toEqual(buttons);
});

test.each<[Status, string]>([
  ["not_connected", "Connect Stripe"],
  ["incomplete", "Continue setup"],
])("from %s, goes to the address the API returns, once", async (stripe_status, name) => {
  answerWith({ stripe_status });
  let calls = 0;
  server.use(
    http.post("/api/stripe/connect", ({ response }) => {
      calls += 1;
      return response(200).json({ url: "https://stripe.example/setup" });
    }),
  );
  openPage();
  await userEvent.click(await button(name));
  await waitFor(() => expect(leaveApp).toHaveBeenCalledWith("https://stripe.example/setup"));
  await userEvent.click(await button("Opening Stripe…"));
  expect(calls).toBe(1);
  expect(leaveApp).toHaveBeenCalledOnce();
});

test("going back from Stripe frees the button and reads the status again", async () => {
  answerWith({ stripe_status: "not_connected" });
  openPage();
  await userEvent.click(await button("Connect Stripe"));
  await button("Opening Stripe…");

  answerWith({ stripe_status: "incomplete" });
  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  expect(await button("Continue setup")).toBeDefined();
});

test.each([
  ["Stripe", () => failure("STRIPE_ERROR", 502), /Stripe isn’t responding/],
  ["the server", () => failure("INTERNAL_ERROR", 500), /Something went wrong on our side/],
  ["the connection", () => HttpResponse.error(), /Check your connection/],
])("says so when %s fails while connecting", async (_name, answer, message) => {
  answerWith({ stripe_status: "not_connected" });
  server.use(http.post("/api/stripe/connect", ({ response }) => response.untyped(answer())));
  openPage();
  await userEvent.click(await button("Connect Stripe"));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toMatch(/^Stripe didn’t open\./);
  expect(alert.textContent).toMatch(message);
  expect(alert.textContent).not.toContain("Raw server text");
  expect(await button("Connect Stripe")).toBeDefined();
  expect(leaveApp).not.toHaveBeenCalled();
});

test("disconnects only after asking, and offers to connect again", async () => {
  let calls = 0;
  server.use(
    http.delete("/api/stripe/connect", ({ response }) => {
      calls += 1;
      return response(200).json({ ...paymentSettings, stripe_status: "not_connected" });
    }),
  );
  openPage();
  await userEvent.click(await button("Disconnect Stripe"));
  const dialog = await screen.findByRole("alertdialog", { name: "Disconnect Stripe?" });
  expect(dialog.textContent).toContain("PayNow payments will use your own QR instead.");
  await userEvent.click(within(dialog).getByRole("button", { name: "Keep Stripe" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(calls).toBe(0);
  expect(document.activeElement).toBe(await button("Disconnect Stripe"));

  await userEvent.click(await button("Disconnect Stripe"));
  await userEvent.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", {
      name: "Disconnect Stripe",
    }),
  );
  expect(await button("Connect Stripe")).toBeDefined();
  expect(calls).toBe(1);
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Stripe PayNow" })),
  );
  expect((await field("UEN")).value).toBe("00000000X");
});

test("warns that PayNow stops when there is no QR to fall back on", async () => {
  answerWith({ paynow: null });
  openPage();
  await userEvent.click(await button("Disconnect Stripe"));
  expect((await screen.findByRole("alertdialog")).textContent).toContain(
    "You won’t be able to take PayNow",
  );
});

test.each([
  ["a payment is open", () => failure("PAYMENTS_PENDING", 409), /^Stripe is still connected\./],
  ["there is no answer", () => HttpResponse.error(), /^Stripe may still be connected\./],
])("keeps Stripe when %s", async (_name, answer, message) => {
  server.use(http.delete("/api/stripe/connect", ({ response }) => response.untyped(answer())));
  openPage();
  await userEvent.click(await button("Disconnect Stripe"));
  await userEvent.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", {
      name: "Disconnect Stripe",
    }),
  );
  expect((await screen.findByRole("alert")).textContent).toMatch(message);
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect((await stripe()).getByText("Ready")).toBeDefined();
});

test("saves PayNow details and shows the QR from the answer", async () => {
  const saves = recordSaves();
  answerWith({ paynow: null });
  openPage();
  expect((await preview()).getByText(/Save your PayNow details/)).toBeDefined();
  expect(screen.queryByText("Demo: do not pay")).toBeNull();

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
  expect((await preview()).getByText("Demo: do not pay")).toBeDefined();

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

test.each(["/api/settings/payments", "/api/me"] as const)(
  "offers to try again when %s does not load",
  async (path) => {
    server.use(
      http.get(path, ({ response }) => response.untyped(failure("INTERNAL_ERROR", 500)), {
        once: true,
      }),
    );
    openPage();
    expect(
      await screen.findByRole("heading", { name: "Payment settings didn’t load" }),
    ).toBeDefined();
    await userEvent.click(await button("Try again"));
    expect((await field("UEN")).value).toBe("00000000X");
  },
);

test.each<Status>(["ready", "not_connected"])(
  "is read-only for the demo shop when Stripe is %s",
  async (stripe_status) => {
    server.use(http.get("/api/me", ({ response }) => response(200).json(demoShop)));
    answerWith({ stripe_status });
    openPage();
    expect(await screen.findByText("These settings can’t be changed.")).toBeDefined();
    for (const label of ["Pay to", "UEN", "Display name"]) {
      expect((await field(label)).matches(":disabled")).toBe(true);
    }
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /Stripe|setup|Save/ })).toBeNull();
    expect((await preview()).getByText("Demo: do not pay")).toBeDefined();
  },
);
