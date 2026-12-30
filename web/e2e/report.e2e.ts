import { expect, test, type Page } from "@playwright/test";
import { query } from "./database.ts";
import { SHOPS } from "./settings.ts";
import { call, payCash, registerForGst, signIn } from "./shop.ts";

const setPaidAt = (orderId: string, time: string) =>
  query(`UPDATE orders SET paid_at = '${time}' WHERE id = '${orderId}'`);

const section = (page: Page, title: string) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: title }) });

async function showDays(page: Page, from: string, to: string) {
  await page.getByLabel("From").fill(from);
  await page.getByLabel("To").fill(to);
}

test("the report adds up every payment method by Singapore day", async ({ page, context }) => {
  await signIn(context, SHOPS.report);
  const { id: item_id } = await call(page, "POST", "/items", {
    name: "Kopi beans",
    price_cents: 2000,
  });
  await call(page, "POST", "/promos", { code: "FIVE", type: "fixed", value: 500 });
  await call(page, "POST", "/promos", { code: "FREE", type: "percent", value: 100 });
  const order = (qty: number, extra = {}) =>
    call(page, "POST", "/orders", { lines: [{ item_id, qty }], ...extra });

  const cash = await order(1);
  const { lines } = await payCash(page, cash.id, 2000);
  await registerForGst(page);

  await call(page, "PUT", "/settings/paynow", {
    type: "uen",
    value: "00000000X",
    display_name: "Test Kopi & Co.",
    is_own_number: true,
  });
  const ownQr = await order(1);
  await call(page, "POST", `/orders/${ownQr.id}/pay/paynow`, { method: "auto" });
  await call(page, "POST", `/orders/${ownQr.id}/confirm-paynow`);

  await page.goto((await call(page, "POST", "/stripe/connect")).url);
  await expect(page.getByText("Ready", { exact: true })).toBeVisible();
  const stripe = await order(2, { discount_percent: 10, promo_code: "FIVE" });
  const { qr_data } = await call(page, "POST", `/orders/${stripe.id}/pay/paynow`, {
    method: "auto",
  });
  expect((await page.request.get(`${qr_data}?result=paid`)).status()).toBe(200);

  const free = await order(1, { promo_code: "FREE" });
  await call(page, "POST", `/orders/${free.id}/pay/none`);

  const { id: refundId } = await call(page, "POST", `/orders/${cash.id}/refunds`, {
    lines: [{ line_id: lines[0].id, qty: 1 }],
    reason: "Wrong item",
    expected_cents: 2000,
  });

  // Singapore's 10 November ends one second before the PayNow sale.
  setPaidAt(cash.id, "2026-11-10T15:59:59Z");
  setPaidAt(ownQr.id, "2026-11-10T16:00:00Z");
  setPaidAt(stripe.id, "2026-11-12T04:00:00Z");
  setPaidAt(free.id, "2026-11-12T05:00:00Z");
  query(`UPDATE refunds SET created_at = '2026-11-12T06:00:00Z' WHERE id = '${refundId}'`);

  await page.goto("/reports");
  await expect(page.getByText(/^No sales on/)).toBeVisible();
  await showDays(page, "2026-11-10", "2026-11-12");
  const totals = page.locator("dl").first();
  await expect(totals).toContainText("Net sales$51.00");
  await expect(totals).toContainText("Gross sales$100.00");
  await expect(totals).toContainText("Discounts−$29.00");
  await expect(totals).toContainText("Refunds−$20.00");
  await expect(section(page, "Net sales by day").getByRole("listitem")).toHaveText([
    "Tue 10 $20.00",
    "Wed 11 $20.00",
    "Thu 12 $11.00",
  ]);
  await expect(page.getByRole("row", { name: "Kopi beans 4 $51.00" })).toBeVisible();

  const methods = section(page, "By payment method");
  await expect(methods).toContainText("Cash$20.00");
  await expect(methods).toContainText("PayNow, own QR$20.00");
  await expect(methods).toContainText("PayNow, Stripe$31.00");
  await expect(methods).toContainText("No payment needed$0.00");
  await expect(page.getByText("Net cash").locator("..")).toContainText("$0.00");
  await expect(section(page, "GST")).toContainText("On sales$4.21");
  await expect(section(page, "Promo codes")).toContainText("FREE, 1 order−$20.00");
  await expect(section(page, "Promo codes")).toContainText("FIVE, 1 order−$5.00");

  await showDays(page, "2026-11-10", "2026-11-10");
  await expect(totals).toContainText("Net sales$20.00");
  await expect(page.getByText("Net GST")).toBeHidden();
});
