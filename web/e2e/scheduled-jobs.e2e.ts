import { expect, test, type Page } from "@playwright/test";
import { minutesAgo, query } from "./database.ts";
import { SHOPS } from "./settings.ts";
import { call, payCash, runSchedule, signIn } from "./shop.ts";

const EVERY_10_MINUTES = "*/10 * * * *";
const NIGHTLY = "0 20 * * *";

const status = async (page: Page, orderId: string) =>
  (await call(page, "GET", `/orders/${orderId}`)).status;

test("unpaid orders over an hour old are cancelled, unless Stripe was paid", async ({
  page,
  context,
}) => {
  await signIn(context, SHOPS.oldOrders);
  const item = await call(page, "POST", "/items", { name: "Kaya jam", price_cents: 850 });
  await call(page, "POST", "/promos", { code: "ONCE", type: "fixed", value: 100, max_uses: 1 });
  await page.goto((await call(page, "POST", "/stripe/connect")).url);
  await expect(page.getByText("Ready", { exact: true })).toBeVisible();
  const order = async (extra = {}): Promise<string> =>
    (await call(page, "POST", "/orders", { lines: [{ item_id: item.id, qty: 1 }], ...extra })).id;
  const showQr = async (orderId: string): Promise<string> =>
    (await call(page, "POST", `/orders/${orderId}/pay/paynow`, { method: "auto" })).qr_data;

  const old = await order({ promo_code: "ONCE" });
  const oldWithQr = await order();
  const oldButPaid = await order();
  const recent = await order();
  const qr = await showQr(oldWithQr);
  await page.request.get(`${await showQr(oldButPaid)}?result=paid&webhook=off`);
  const setAge = (minutes: number, ...ids: string[]) =>
    query(`UPDATE orders SET created_at = '${minutesAgo(minutes)}'
      WHERE id IN (${ids.map((id) => `'${id}'`).join(", ")})`);
  setAge(61, old, oldWithQr, oldButPaid);
  setAge(55, recent);

  await runSchedule(page, EVERY_10_MINUTES);

  expect(await status(page, old)).toBe("cancelled");
  expect(await status(page, oldWithQr)).toBe("cancelled");
  expect(await status(page, oldButPaid)).toBe("paid");
  expect(await status(page, recent)).toBe("pending");
  const payment = await page.request.get(qr.replace("/scan/", "/v1/payment_intents/"));
  expect(await payment.json()).toMatchObject({ status: "canceled" });
  await order({ promo_code: "ONCE" });
  await page.goto(`/pay/${old}`);
  await expect(page.getByText("This order was cancelled")).toBeVisible();
});

test("the demo shop returns to its seed data overnight", async ({ page }) => {
  await call(page, "POST", "/auth/demo");
  await runSchedule(page, NIGHTLY);
  const seeded = await call(page, "GET", "/items");
  const names = (items: { name: string }[]) => items.map(({ name }) => name).sort();
  const added = await call(page, "POST", "/items", { name: "Visitor item", price_cents: 100 });
  await call(page, "DELETE", `/items/${seeded[0].id}`);
  const lines = [{ item_id: added.id, qty: 1 }];
  const { id } = await call(page, "POST", "/orders", { lines });
  const sold = await payCash(page, id, 100);
  query(`UPDATE owners SET stripe_account_id = 'acct_demo', stripe_linked = 1,
    stripe_status = 'ready' WHERE is_demo = 1`);
  const waiting = await call(page, "POST", "/orders", { lines });
  const { qr_data } = await call(page, "POST", `/orders/${waiting.id}/pay/paynow`, {
    method: "auto",
  });
  await page.goto("/pos");
  await page.getByRole("main").getByRole("button", { name: "Visitor item" }).first().click();
  await expect(page.getByRole("button", { name: "Pay $1.00" })).toBeVisible();

  await runSchedule(page, NIGHTLY);

  const payment = await page.request.get(qr_data.replace("/scan/", "/v1/payment_intents/"));
  expect(await payment.json()).toMatchObject({ status: "canceled" });
  expect(names(await call(page, "GET", "/items"))).toEqual(names(seeded));
  const { orders } = await call(page, "GET", "/orders");
  expect(orders).toHaveLength(10);
  expect(orders[0].order_no > sold.order_no).toBe(true);
  await page.reload();
  await expect(page.getByText("Unknown item")).toBeVisible();
  await page.goto(sold.invoice.url);
  await expect(page.getByText("We can’t find that invoice")).toBeVisible();
});

test("the nightly job deletes expired sessions and past usage counts", async ({ page }) => {
  query(`
    INSERT INTO sessions (id_hash, owner_id, expires_at)
      VALUES ('expired', 'oldOrders', '${minutesAgo(1)}');
    INSERT INTO usage_counters (key, day, count, max_count) VALUES ('old', '2026-01-01', 1, 1);`);
  await runSchedule(page, NIGHTLY);
  expect(query("SELECT id_hash FROM sessions WHERE id_hash = 'expired'")).toEqual([]);
  expect(query("SELECT key FROM usage_counters WHERE key = 'old'")).toEqual([]);
});
