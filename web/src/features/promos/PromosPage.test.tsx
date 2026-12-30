import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { beforeEach, expect, test, vi } from "vitest";
import App from "../../App.tsx";
import { promos } from "../../mocks/handlers/promos.ts";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import PromosPage from "./PromosPage.tsx";

type Call = { method: string; path: string; body: unknown };

let calls: Call[];

beforeEach(() => {
  calls = [];
  server.events.removeAllListeners();
  server.events.on("request:start", async ({ request }) => {
    if (request.method === "GET") return;
    const call: Call = { method: request.method, path: new URL(request.url).pathname, body: null };
    calls.push(call);
    const body = await request.clone().text();
    call.body = body ? JSON.parse(body) : null;
  });
});

function open(path = "/promos") {
  const router = createMemoryRouter([{ path: "/promos", element: <PromosPage /> }], {
    initialEntries: [path],
  });
  render(<App router={router} />);
  return router;
}

const table = async () => within(await screen.findByRole("table"));
const editor = async (name = "Edit promo code") =>
  within(await screen.findByRole("complementary", { name }));
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const press = (name: string) => userEvent.click(screen.getAllByRole("button", { name })[0]!);
const problem = async (title = "Not saved.") =>
  (await screen.findByText(title)).parentElement!.textContent;

async function retype(label: string, text: string) {
  await userEvent.clear(field(label));
  if (text) await userEvent.type(field(label), text);
}

test("lists every code with its status, use, dates and value", async () => {
  open();
  const rows = (await table()).getAllByRole("row").map((row) => row.textContent);
  expect(rows.slice(1)).toEqual([
    "WELCOME2Active12 of 100From 1 Dec 2026$2.00 offMin. $10.00",
    "KOPI10Used up50 of 50From 1 Dec 202610% off",
    "DEC25Ended311 to 25 Dec 2026$2.00 offMin. $10.00",
    "CNY5Scheduled01 to 28 Feb 2027$5.00 offMin. $30.00",
    "OPENING5Inactive12 of 50Any day5% off",
  ]);
  expect(screen.getByText("31 used, 1 to 25 Dec 2026, spend $10.00 or more")).toBeDefined();
});

test("announces loading", async () => {
  server.use(http.get("/api/promos", () => new Promise<never>(() => {})));
  open();
  expect(await screen.findByText("Loading")).toBeDefined();
});

test("a shop without codes offers to create the first one", async () => {
  server.use(http.get("/api/promos", ({ response }) => response(200).json([])));
  open();
  expect(
    await screen.findByRole("heading", { name: "Create your first promo code" }),
  ).toBeDefined();
  await press("New promo code");
  expect(await editor("New promo code")).toBeDefined();
});

test("codes that did not load can be tried again", async () => {
  server.use(
    http.get(
      "/api/promos",
      ({ response }) =>
        response.untyped(
          HttpResponse.json(
            { error: { code: "INTERNAL_ERROR", message: "Oops." } },
            { status: 500 },
          ),
        ),
      { once: true },
    ),
  );
  open();
  expect((await screen.findByRole("alert")).textContent).toContain("Promo codes didn’t load");
  await press("Try again");
  expect((await table()).getAllByRole("link")).toHaveLength(promos.length);
});

test("creates a code, says so and puts focus back on the button", async () => {
  const router = open();
  await table();
  await press("New promo code");
  await editor("New promo code");
  await userEvent.type(field("Code (optional)"), "teh2");
  await userEvent.selectOptions(field("Type"), "Amount");
  await userEvent.type(field("Amount off"), "2");
  await userEvent.type(field("First day (optional)"), "2027-01-01");
  await userEvent.type(field("Last day (optional)"), "2027-01-31");
  await userEvent.type(field("Use limit"), "100");
  await userEvent.type(field("Min. spend"), "10");
  await press("Create code");

  expect(await screen.findByText("TEH2 created.")).toBeDefined();
  expect(router.state.location.search).toBe("");
  expect(calls).toEqual([
    {
      method: "POST",
      path: "/api/promos",
      body: {
        code: "TEH2",
        type: "fixed",
        value: 200,
        max_uses: 100,
        starts_on: "2027-01-01",
        ends_on: "2027-01-31",
        min_spend_cents: 1000,
      },
    },
  ]);
  await waitFor(() => expect(document.activeElement?.textContent).toBe("New promo code"));
});

test("shows the code the server made up", async () => {
  open("/promos?promo=new");
  await editor("New promo code");
  await userEvent.type(field("Percent off"), "15");
  await press("Create code");
  expect(await screen.findByText("NEWCODE1 created.")).toBeDefined();
  expect(calls[0]!.body).toMatchObject({ code: null, type: "percent", value: 15 });
});

test("explains each problem under its field and sends nothing", async () => {
  open("/promos?promo=new");
  await editor("New promo code");
  await table();
  await userEvent.type(field("Code (optional)"), "welcome2");
  await userEvent.type(field("Percent off"), "101");
  await press("Create code");

  expect(await problem()).toBe("Not saved. Fix the 2 fields below.");
  expect(document.activeElement).toBe(field("Code (optional)"));
  expect(screen.getByText("You already have this code. Use another one.")).toBeDefined();
  expect(screen.getByRole("textbox", { description: "Enter a whole number from 1 to 100." })).toBe(
    field("Percent off"),
  );

  await userEvent.selectOptions(field("Type"), "Amount");
  expect(await problem()).toBe("Not saved. Fix the field below.");
  expect(field("Amount off").value).toBe("101");
  expect(calls).toEqual([]);
});

test("a half-typed date is a problem, not a missing date", async () => {
  open("/promos?promo=new");
  await editor("New promo code");
  await userEvent.type(field("Percent off"), "10");
  Object.defineProperty(field("Last day (optional)"), "validity", { value: { valid: false } });
  await press("Create code");
  expect(await screen.findByText("Enter a full date, or clear it.")).toBeDefined();
  expect(calls).toEqual([]);
});

test("a code the server refuses is explained, and what was typed is kept", async () => {
  server.use(
    http.post("/api/promos", ({ response }) =>
      response(422).json({ error: { code: "VALIDATION", message: "Duplicate." } }),
    ),
  );
  open("/promos?promo=new");
  await editor("New promo code");
  await userEvent.type(field("Code (optional)"), "TEH2");
  await userEvent.type(field("Percent off"), "10");
  await press("Create code");
  expect(await problem()).toBe("Not saved. Check the details. The code may already be in use.");
  expect(field("Code (optional)").value).toBe("TEH2");
});

test("says when the demo shop has reached its limit of new codes", async () => {
  server.use(
    http.post("/api/promos", ({ response }) =>
      response(429).json({ error: { code: "LIMIT_REACHED", message: "Limit reached." } }),
    ),
  );
  open("/promos?promo=new");
  await editor("New promo code");
  await userEvent.type(field("Percent off"), "10");
  await press("Create code");
  expect(await problem()).toBe(
    "Not saved. The demo shop has reached today’s limit of new codes. Try again tomorrow.",
  );
});

test("saves only the changed terms and puts focus back on the code", async () => {
  const router = open();
  await userEvent.click((await table()).getByRole("link", { name: "WELCOME2" }));
  const panel = await editor();
  expect(router.state.location.search).toBe("?promo=promo-welcome2");
  expect(panel.getByText("$2.00 off, 12 of 100 used")).toBeDefined();
  expect(panel.queryByLabelText("Type")).toBeNull();
  expect(field("Min. spend").value).toBe("$10.00");

  await retype("Use limit", "");
  await retype("Min. spend", "12.50");
  await press("Save code");

  expect(await screen.findByText("WELCOME2 saved.")).toBeDefined();
  expect(calls).toEqual([
    {
      method: "PATCH",
      path: "/api/promos/promo-welcome2",
      body: { max_uses: null, min_spend_cents: 1250 },
    },
  ]);
  await waitFor(() =>
    expect(document.activeElement?.getAttribute("href")).toBe("/promos?promo=promo-welcome2"),
  );
});

test("the use limit cannot go below the uses so far", async () => {
  open("/promos?promo=promo-kopi10");
  await editor();
  await retype("Use limit", "49");
  await press("Save code");
  expect(await screen.findByText("Enter 50 or more. Uses so far: 50.")).toBeDefined();
  expect(calls).toEqual([]);
});

test("a use counted while the form was open is taken into account", async () => {
  let used_count = 12;
  server.use(
    http.get("/api/promos", ({ response }) => response(200).json([{ ...promos[0]!, used_count }])),
    http.patch("/api/promos/{promo_id}", ({ response }) =>
      response(422).json({ error: { code: "VALIDATION", message: "Too low." } }),
    ),
  );
  open("/promos?promo=promo-welcome2");
  await editor();
  used_count = 13;
  await retype("Use limit", "12");
  await press("Save code");
  expect(await problem()).toBe("Not saved. Check the details and try again.");
  await press("Save code");
  expect(await screen.findByText("Enter 13 or more. Uses so far: 13.")).toBeDefined();
  expect(calls).toHaveLength(1);
});

test("offline, says so and keeps what was typed", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  server.use(
    http.patch("/api/promos/{promo_id}", ({ response }) => response.untyped(HttpResponse.error())),
  );
  open("/promos?promo=promo-welcome2");
  await editor();
  await retype("Use limit", "200");
  await press("Save code");
  expect(await problem()).toBe("Not saved. Check your connection and try again.");
  expect(field("Use limit").value).toBe("200");
});

test("cannot be saved twice at once", async () => {
  server.use(http.post("/api/promos", () => new Promise<never>(() => {})));
  open("/promos?promo=new");
  await editor("New promo code");
  await userEvent.type(field("Percent off"), "10");
  await press("Create code");
  await screen.findByRole("button", { name: "Saving…" });
  await press("Saving…");
  await userEvent.type(field("Percent off"), "{Enter}");
  expect(calls).toHaveLength(1);
});

test("asks before deactivating a code", async () => {
  open("/promos?promo=promo-welcome2");
  await editor();
  await press("Deactivate code");
  let dialog = within(await screen.findByRole("alertdialog", { name: "Deactivate WELCOME2?" }));
  await userEvent.click(dialog.getByRole("button", { name: "Keep code" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  await waitFor(() => expect(document.activeElement?.textContent).toBe("Deactivate code"));
  expect(calls).toEqual([]);

  await press("Deactivate code");
  dialog = within(await screen.findByRole("alertdialog"));
  await userEvent.click(dialog.getByRole("button", { name: "Deactivate code" }));
  expect(await screen.findByText("WELCOME2 deactivated.")).toBeDefined();
  expect(calls).toEqual([{ method: "DELETE", path: "/api/promos/promo-welcome2", body: null }]);
});

test("says when a code was not deactivated", async () => {
  server.use(
    http.delete("/api/promos/{promo_id}", ({ response }) => response.untyped(HttpResponse.error())),
  );
  open("/promos?promo=promo-welcome2");
  await editor();
  await press("Deactivate code");
  const dialog = within(await screen.findByRole("alertdialog"));
  await userEvent.click(dialog.getByRole("button", { name: "Deactivate code" }));
  expect(await problem("Not deactivated.")).toContain("Check your connection and try again.");
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("an inactive code can only be read", async () => {
  open("/promos?promo=promo-opening5");
  const panel = await editor();
  expect(panel.getByText("This code is inactive and can’t be turned back on.")).toBeDefined();
  expect(panel.getByRole<HTMLFieldSetElement>("group").disabled).toBe(true);
  expect(panel.queryByRole("button", { name: "Save code" })).toBeNull();
  expect(panel.queryByRole("button", { name: "Deactivate code" })).toBeNull();
});

test("a code that is not in the shop says so", async () => {
  const router = open("/promos?promo=gone");
  expect(
    await screen.findByRole("heading", { name: "We can’t find that promo code" }),
  ).toBeDefined();
  await press("Back to promos");
  expect(router.state.location.search).toBe("");
});
