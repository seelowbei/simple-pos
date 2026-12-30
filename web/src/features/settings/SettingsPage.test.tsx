import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { expect, test } from "vitest";
import App from "../../App.tsx";
import type { Schemas } from "../../lib/api.ts";
import { settings } from "../../mocks/handlers/settings.ts";
import { shop, signedInTo } from "../../mocks/handlers/shop.ts";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import { routes } from "../../router.tsx";
// Loaded here, so a slow first load on demand does not use up a test's waiting time.
import "../../components/layout/CashierLayout.tsx";
import "./SettingsPage.tsx";

const openPage = () =>
  render(<App router={createMemoryRouter(routes, { initialEntries: ["/settings"] })} />);

const field = (label: string) => screen.findByLabelText<HTMLInputElement>(label);
const saveButton = () => screen.getByRole("button", { name: "Save settings" });

async function retype(label: string, text: string) {
  const input = await field(label);
  await userEvent.clear(input);
  if (text) await userEvent.type(input, text);
}

function recordSaves() {
  const saves: Schemas["SettingsUpdate"][] = [];
  server.use(
    http.patch("/api/settings", async ({ request, response }) => {
      const update = await request.json();
      saves.push(update);
      return response(200).json({ ...settings, ...update });
    }),
  );
  return saves;
}

const failure = (code: Schemas["ErrorCode"], status: number, message = "Raw server text") =>
  HttpResponse.json({ error: { code, message } }, { status });

test("shows a loading state, then the saved settings", async () => {
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  server.use(
    http.get("/api/settings", async ({ response }) => {
      await answered;
      return response(200).json(settings);
    }),
  );
  openPage();
  expect(await screen.findByText("Loading")).toBeDefined();
  answer();
  expect((await field("Shop name")).value).toBe("Tiong Lane Cafe");
  expect((await field("Address")).value).toBe(settings.shop_address);
  expect((await field("This shop is GST-registered")).checked).toBe(true);
  expect((await field("GST registration number")).value).toBe("M0-0000000-0");
  expect((await field("GST rate, %")).value).toBe("9");
  expect((await field("Maximum cart discount, %")).value).toBe("20");
  expect(screen.queryByText("Loading")).toBeNull();
});

test("links to the payment and account settings", async () => {
  openPage();
  const link = await screen.findByRole("link", { name: "Payments" });
  expect(link.getAttribute("href")).toBe("/settings/payments");
  const account = screen.getByRole("link", { name: "Account" });
  expect(account.getAttribute("href")).toBe("/settings/account");
  expect(screen.getByRole("link", { name: "Shop" }).getAttribute("aria-current")).toBe("page");
});

test("saves every field, and the menu shows the new shop name", async () => {
  const saves = recordSaves();
  server.use(
    http.get("/api/me", ({ response }) =>
      response(200).json(signedInTo({ ...shop, shop_name: saves[0]?.shop_name ?? shop.shop_name })),
    ),
  );
  openPage();
  await retype("Shop name", " Kopi Corner ");
  await retype("GST rate, %", "8.5");
  await retype("Maximum cart discount, %", "15");
  await userEvent.click(saveButton());

  expect(await screen.findByText(/Settings saved/)).toBeDefined();
  expect(saves).toEqual([
    {
      shop_name: "Kopi Corner",
      shop_address: settings.shop_address,
      gst_registered: true,
      gst_reg_no: settings.gst_reg_no,
      gst_rate_bp: 850,
      max_discount_percent: 15,
    },
  ]);
  expect((await field("Shop name")).value).toBe("Kopi Corner");
  expect(await screen.findByText("Kopi Corner")).toBeDefined();

  await retype("Shop name", "Another name");
  expect(screen.queryByText(/Settings saved/)).toBeNull();
});

test("explains each problem under its field and sends nothing", async () => {
  const saves = recordSaves();
  openPage();
  await retype("Shop name", "");
  await retype("GST rate, %", "nine");
  await userEvent.click(saveButton());

  expect(screen.getByRole("alert").textContent).toBe("Not saved. Fix the 2 fields below.");
  const name = await field("Shop name");
  expect(name.getAttribute("aria-invalid")).toBe("true");
  const errorId = name.getAttribute("aria-describedby")!.split(" ")[0]!;
  expect(document.getElementById(errorId)?.textContent).toBe("Enter a shop name.");
  await waitFor(() => expect(document.activeElement).toBe(name));
  expect((await field("GST rate, %")).value).toBe("nine");
  expect(saves).toEqual([]);

  await userEvent.type(name, "Kopi Corner");
  expect(screen.getByRole("alert").textContent).toBe("Not saved. Fix the field below.");
  await retype("GST rate, %", "9");
  expect(screen.queryByRole("alert")).toBeNull();
  await userEvent.click(saveButton());
  expect(await screen.findByText(/Settings saved/)).toBeDefined();
});

test("hides the GST number and rate when the shop is not registered", async () => {
  const saves = recordSaves();
  openPage();
  await retype("GST rate, %", "nine");
  await userEvent.click(await field("This shop is GST-registered"));
  expect(screen.queryByLabelText("GST registration number")).toBeNull();
  expect(screen.queryByLabelText("GST rate, %")).toBeNull();

  await userEvent.click(saveButton());
  expect(await screen.findByText(/Settings saved/)).toBeDefined();
  expect(saves[0]).toMatchObject({ gst_registered: false });
  expect(saves[0]).not.toHaveProperty("gst_reg_no");
  expect(saves[0]).not.toHaveProperty("gst_rate_bp");
});

test("cannot be saved twice at once, and keeps what is typed while saving", async () => {
  let saves = 0;
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  server.use(
    http.patch("/api/settings", async ({ request, response }) => {
      saves += 1;
      const update = await request.json();
      await answered;
      return response(200).json({ ...settings, ...update });
    }),
  );
  openPage();
  await retype("Shop name", "Kopi");
  await userEvent.click(saveButton());
  await userEvent.click(await screen.findByRole("button", { name: "Saving…" }));
  await userEvent.type(await field("Shop name"), " Corner{Enter}");
  answer();
  await screen.findByRole("button", { name: "Save settings" });

  expect(saves).toBe(1);
  expect((await field("Shop name")).value).toBe("Kopi Corner");
  expect(screen.queryByText(/Settings saved/)).toBeNull();
});

test.each([
  ["a server error", () => failure("INTERNAL_ERROR", 500), /Something went wrong on our side/],
  ["a refused value", () => failure("VALIDATION", 422), /Check the fields/],
  ["the demo lock", () => failure("DEMO_LOCKED", 403), /demo shop’s settings/],
  ["no connection", () => HttpResponse.error(), /Check your connection/],
])("keeps what was typed after %s", async (_name, answer, message) => {
  server.use(http.patch("/api/settings", ({ response }) => response.untyped(answer())));
  openPage();
  await retype("Shop name", "Kopi Corner");
  await userEvent.click(saveButton());

  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toMatch(/^Not saved\./);
  expect(alert.textContent).toMatch(message);
  expect(alert.textContent).not.toContain("Raw server text");
  await waitFor(() => expect(document.activeElement?.contains(alert)).toBe(true));
  expect((await field("Shop name")).value).toBe("Kopi Corner");
});

test.each([
  ["/api/settings", "Settings didn’t load"],
  ["/api/me", "Your shop didn’t load"],
] as const)("offers to try again when %s does not load", async (path, title) => {
  server.use(
    http.get(path, ({ response }) => response.untyped(failure("INTERNAL_ERROR", 500)), {
      once: true,
    }),
  );
  openPage();
  expect(await screen.findByRole("heading", { name: title })).toBeDefined();
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect((await field("Shop name")).value).toBe("Tiong Lane Cafe");
});

test("is read-only for the demo shop", async () => {
  server.use(
    http.get("/api/me", ({ response }) =>
      response(200).json(signedInTo({ ...shop, is_demo: true })),
    ),
  );
  openPage();
  expect(await screen.findByText("These settings can’t be changed.")).toBeDefined();
  const controls = [...screen.getAllByRole("textbox"), screen.getByRole("checkbox")];
  expect(controls).toHaveLength(6);
  for (const control of controls) expect(control.matches(":disabled")).toBe(true);
  expect(screen.queryByRole("button", { name: "Save settings" })).toBeNull();
});
