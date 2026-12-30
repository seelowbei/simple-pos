import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import App from "../../App.tsx";
import type { Schemas } from "../../lib/api.ts";
import { salesReport } from "../../mocks/handlers/reports.ts";
import { http } from "../../mocks/http.ts";
import { server } from "../../mocks/server.ts";
import { routes } from "../../router.tsx";
// Loaded here, so a slow first load on demand does not use up a test's waiting time.
import "../../components/layout/CashierLayout.tsx";
import "./ReportsPage.tsx";

type Report = Schemas["SalesReport"];

const report: Report = {
  gross_sales_cents: 318_100,
  discounts_cents: 21_460,
  refunds_cents: 3740,
  net_sales_cents: 292_900,
  by_day: [
    { day: "2026-12-23", net_sales_cents: 293_860 },
    { day: "2026-12-24", net_sales_cents: 0 },
    { day: "2026-12-25", net_sales_cents: -960 },
  ],
  by_item: [
    { item_id: "a", name: "Kopi O", qty: 1312, net_sales_cents: 46_810 },
    { item_id: "b", name: "Chicken rice", qty: 88, net_sales_cents: 43_160 },
    { item_id: "c", name: "Nasi lemak", qty: 74, net_sales_cents: 38_290 },
    { item_id: "d", name: "Kaya toast set", qty: 79, net_sales_cents: 35_640 },
    { item_id: "e", name: "Laksa", qty: 52, net_sales_cents: 28_420 },
    { item_id: "f", name: "Curry puff", qty: -2, net_sales_cents: -440 },
  ],
  by_payment_method: [
    { method: "cash", total_cents: 118_420 },
    { method: "paynow_stripe", total_cents: 132_070 },
    { method: "paynow_manual", total_cents: 46_150 },
    { method: "none", total_cents: 0 },
  ],
  by_promo_code: [
    { code: "WELCOME2", order_count: 23, discount_cents: 4600 },
    { code: "KOPI10", order_count: 1, discount_cents: 180 },
  ],
  gst: { sales_cents: 24_493, refunds_cents: 309, net_cents: 24_184 },
  cash: { sales_cents: 118_420, refunds_cents: 3740, net_cents: 114_680 },
};

const noSales: Report = {
  gross_sales_cents: 0,
  discounts_cents: 0,
  refunds_cents: 0,
  net_sales_cents: 0,
  by_day: [{ day: "2026-12-29", net_sales_cents: 0 }],
  by_item: [],
  by_payment_method: [],
  by_promo_code: [],
  gst: { sales_cents: 0, refunds_cents: 0, net_cents: 0 },
  cash: { sales_cents: 0, refunds_cents: 0, net_cents: 0 },
};

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-29T17:00:00Z"));
});
afterEach(() => {
  vi.restoreAllMocks();
});

const openPage = () =>
  render(<App router={createMemoryRouter(routes, { initialEntries: ["/reports"] })} />);

function answerWith(body: Report) {
  const asked: string[] = [];
  server.use(
    http.get("/api/reports/sales", ({ query, response }) => {
      asked.push(`${query.get("from")} ${query.get("to")}`);
      return response(200).json(body);
    }),
  );
  return asked;
}

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const setDate = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });

const amount = (label: string, list: Pick<typeof screen, "getByText"> = screen) =>
  list.getByText(label).nextElementSibling?.textContent;
const section = (title: string) =>
  within(screen.getByRole("heading", { name: title }).closest("section")!);

test("shows the last seven Singapore days after a loading state", async () => {
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  const asked: string[] = [];
  server.use(
    http.get("/api/reports/sales", async ({ query, response }) => {
      asked.push(`${query.get("from")} ${query.get("to")}`);
      await answered;
      return response(200).json(report);
    }),
  );
  openPage();
  await screen.findByLabelText("From");
  expect(await screen.findByText("Loading")).toBeDefined();
  expect(field("From").value).toBe("2026-12-24");
  expect(field("To").value).toBe("2026-12-30");
  answer();
  expect(await screen.findByText("Net sales by day, December")).toBeDefined();
  expect(screen.queryByText("Loading")).toBeNull();
  expect(asked).toEqual(["2026-12-24 2026-12-30"]);
});

test("shows the API's totals and breakdowns, with minus signs added", async () => {
  answerWith(report);
  openPage();
  await screen.findByText("Gross sales");
  expect(screen.getAllByText("$2,929.00")).toHaveLength(1);
  expect(amount("Gross sales")).toBe("$3,181.00");
  expect(amount("Discounts")).toBe("−$214.60");
  expect(amount("Refunds")).toBe("−$37.40");

  const methods = section("By payment method");
  expect(amount("Cash", methods)).toBe("$1,184.20");
  expect(amount("PayNow, Stripe", methods)).toBe("$1,320.70");
  expect(amount("PayNow, own QR", methods)).toBe("$461.50");
  expect(amount("No payment needed", methods)).toBe("$0.00");
  expect(amount("Cash refunds")).toBe("−$37.40");
  expect(amount("Net cash")).toBe("$1,146.80");
  expect(amount("On refunds")).toBe("−$3.09");
  expect(amount("Net GST")).toBe("$241.84");
  expect(amount("WELCOME2, 23 orders")).toBe("−$46.00");
  expect(amount("KOPI10, 1 order")).toBe("−$1.80");
});

test("leaves GST out when the shop has none", async () => {
  answerWith({ ...report, gst: noSales.gst });
  openPage();
  await screen.findByText("Gross sales");
  expect(screen.queryByText(/GST/)).toBeNull();
});

test("a short range lists every day with its amount, including a negative one", async () => {
  answerWith(report);
  openPage();
  await screen.findByText("Gross sales");
  const days = section("Net sales by day, December").getAllByRole("listitem");
  expect(days.map((day) => day.textContent)).toEqual([
    "Wed 23 $2,938.60",
    "Thu 24 $0.00",
    "Fri 25 −$9.60",
  ]);
  expect(screen.queryByRole("slider")).toBeNull();
});

test("shows the top five items in the API's order, then all of them", async () => {
  answerWith(report);
  openPage();
  await screen.findByText("Gross sales");
  const rows = () =>
    screen.getAllByRole("row").map((row) => [...row.children].map((cell) => cell.textContent));
  expect(rows()).toHaveLength(6);
  expect(rows()[1]).toEqual(["Kopi O", "1,312", "$468.10"]);

  await userEvent.click(screen.getByRole("button", { name: "Show all 6 items" }));
  expect(rows()[6]).toEqual(["Curry puff", "−2", "−$4.40"]);
  await userEvent.click(screen.getByRole("button", { name: "Show top 5" }));
  expect(rows()).toHaveLength(6);
});

test("a long range has a slider that reads out each day, and a table", async () => {
  openPage();
  await screen.findByText("Gross sales");
  setDate("From", "2025-12-30");
  const slider = await screen.findByRole<HTMLInputElement>("slider", { name: "Day" });
  const { by_day } = salesReport("2025-12-30", "2026-12-30");
  expect(by_day).toHaveLength(366);
  expect(slider.max).toBe("365");
  expect(slider.getAttribute("aria-valuetext")).toMatch(/^Wed 30 Dec 2026, /);

  fireEvent.change(slider, { target: { value: "0" } });
  expect(slider.getAttribute("aria-valuetext")).toMatch(/^Tue 30 Dec 2025, /);

  const table = screen.getByRole("region", { name: "Net sales by day", hidden: true });
  expect(table.querySelectorAll("tbody tr")).toHaveLength(366);
});

test("pointing at a bar of a long range chooses its day", async () => {
  openPage();
  await screen.findByText("Gross sales");
  setDate("From", "2026-12-21");
  const slider = await screen.findByRole("slider", { name: "Day" });
  const bars = screen.getByTestId("daily-bars");
  vi.spyOn(bars, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 100, 100));

  fireEvent.pointerMove(bars, { clientX: 25 });
  expect(slider.getAttribute("aria-valuetext")).toMatch(/^Wed 23 Dec 2026, /);
  fireEvent.pointerDown(bars, { clientX: 100 });
  expect(slider.getAttribute("aria-valuetext")).toMatch(/^Wed 30 Dec 2026, /);
});

test("says when there are no sales on the chosen dates", async () => {
  answerWith(noSales);
  openPage();
  expect(
    await screen.findByRole("heading", { name: "No sales on 24 to 30 Dec 2026" }),
  ).toBeDefined();
  expect(screen.queryByText("Net sales")).toBeNull();
  expect(screen.queryByRole("complementary")).toBeNull();
});

test("dates with only refunds still show the report", async () => {
  answerWith({ ...noSales, refunds_cents: 500, net_sales_cents: -500 });
  openPage();
  const label = await screen.findByText("Net sales", { selector: "dt" });
  expect(label.nextElementSibling?.textContent).toBe("−$5.00");
  expect(screen.getByText("No payments on these dates.")).toBeDefined();
  expect(screen.getByText("No promo codes used on these dates.")).toBeDefined();
});

test.each([
  ["From", "2026-12-31", "The dates are the wrong way round"],
  ["From", "2025-12-29", "These dates are too far apart"],
  ["To", "", "Choose both dates"],
])("explains %s set to “%s” without asking the API", async (label, value, title) => {
  const asked = answerWith(report);
  openPage();
  await screen.findByText("Gross sales");
  setDate(label, value);

  expect(screen.getByRole("heading", { name: title })).toBeDefined();
  expect(screen.queryByText("Gross sales")).toBeNull();
  const input = field(label);
  expect(input.getAttribute("aria-invalid")).toBe("true");
  const message = document.getElementById(input.getAttribute("aria-describedby")!);
  expect(message?.textContent).toContain(title);
  expect(asked).toHaveLength(1);

  setDate("From", "2026-12-28");
  setDate("To", "2026-12-29");
  await screen.findByText("Gross sales");
  expect(input.getAttribute("aria-invalid")).toBeNull();
  expect(asked.at(-1)).toBe("2026-12-28 2026-12-29");
});

test("says the report didn’t load, and tries again", async () => {
  server.use(
    http.get("/api/reports/sales", ({ response }) =>
      response.untyped(
        HttpResponse.json(
          { error: { code: "NOT_IMPLEMENTED", message: "Raw server text" } },
          { status: 501 },
        ),
      ),
    ),
  );
  openPage();
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toBe("The report didn’t loadSomething went wrong on our side.");

  answerWith(report);
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.getByText("Gross sales")).toBeDefined());
  expect(screen.queryByRole("alert")).toBeNull();
});
