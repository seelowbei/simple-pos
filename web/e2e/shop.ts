import { expect, type BrowserContext, type Page } from "@playwright/test";
import { PORT } from "./settings.ts";

const address = `http://localhost:${PORT}`;

export const signIn = (context: BrowserContext, session: string) =>
  context.addCookies([{ name: "session", value: session, url: address }]);

export const addItem = (page: Page, name: string, price_cents: number) =>
  page.request.post("/api/items", { headers: { Origin: address }, data: { name, price_cents } });

/** Call the API as the signed-in shop, for the steps that a check is not about. */
export async function call(page: Page, method: string, path: string, data?: object) {
  const headers = { Origin: address, "Idempotency-Key": crypto.randomUUID() };
  const answer = await page.request.fetch(`/api${path}`, { method, headers, data });
  expect(answer.ok(), `${method} ${path}: ${await answer.text()}`).toBe(true);
  return answer.json();
}

export const registerForGst = (page: Page) =>
  call(page, "PATCH", "/settings", {
    shop_address: "1 Example Street, Singapore 000001",
    gst_registered: true,
    gst_reg_no: "M00000000X",
  });

export const payCash = (page: Page, orderId: string, received_cents: number) =>
  call(page, "POST", `/orders/${orderId}/pay/cash`, { received_cents });

/** Run the scheduled jobs of one cron from wrangler.jsonc. */
export async function runSchedule(page: Page, cron: string) {
  const answer = await page.request.get("/cdn-cgi/local/scheduled", { params: { cron } });
  expect(answer.status()).toBe(200);
}

/** Sign in to the demo shop, the only one with Stripe. Reading its settings checks the account. */
export async function openDemo(page: Page) {
  await call(page, "POST", "/auth/demo");
  expect((await call(page, "GET", "/settings/payments")).stripe_ready).toBe(true);
}

/** Put one item in a new sale, press Pay and choose a PayNow method. */
export async function startPayNow(page: Page, item: string, method = "PayNow") {
  await page.goto("/pos");
  await page.getByRole("main").getByRole("button", { name: item }).first().click();
  await page.getByRole("button", { name: /^Pay \$/ }).click();
  await page.getByRole("tab", { name: method, exact: true }).click();
}
