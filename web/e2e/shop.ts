import type { BrowserContext, Page } from "@playwright/test";
import { PORT } from "./settings.ts";

const address = `http://localhost:${PORT}`;

export const signIn = (context: BrowserContext, session: string) =>
  context.addCookies([{ name: "session", value: session, url: address }]);

export const addItem = (page: Page, name: string, price_cents: number) =>
  page.request.post("/api/items", { headers: { Origin: address }, data: { name, price_cents } });

/** Put one item in a new sale and press Pay. */
export async function startPayment(page: Page, item: string) {
  await page.goto("/pos");
  await page.getByRole("main").getByRole("button", { name: item }).first().click();
  await page.getByRole("button", { name: /^Pay \$/ }).click();
}
