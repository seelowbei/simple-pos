import { expect, test, type Page } from "@playwright/test";
import { SHOPS } from "./settings.ts";
import { call, payCash, signIn } from "./shop.ts";

// MAILPIT_URL is not set here, so each email is counted but sent nowhere.

async function sell(page: Page) {
  const item = await call(page, "POST", "/items", { name: "Kaya toast", price_cents: 500 });
  const lines = [{ item_id: item.id, qty: 1 }];
  const { id } = await call(page, "POST", "/orders", { lines });
  return (await payCash(page, id, 500)).invoice.url as string;
}

async function sendTo(page: Page, address: string) {
  await page.getByLabel("Email a copy").getByRole("textbox").fill(address);
  await page.getByRole("button", { name: "Send email" }).click();
}

const email = (page: Page, invoiceUrl: string) =>
  page.request.post("/api/public/invoice/email", {
    headers: { "X-Invoice-Token": invoiceUrl.split("#")[1]! },
    data: { email: "customer@example.com" },
  });

test("an invoice can be emailed 3 times", async ({ page, context, browser }) => {
  await signIn(context, SHOPS.invoiceEmail);
  const url = await sell(page);
  const visitor = await browser.newContext();
  const invoice = await visitor.newPage();
  const oldTab = await visitor.newPage();
  await Promise.all([invoice.goto(url), oldTab.goto(url)]);
  await expect(oldTab.getByText("3 emails left for this invoice.")).toBeVisible();

  await sendTo(invoice, "customer@");
  await expect(invoice.getByText("Enter an email address, such as")).toBeVisible();
  for (const left of ["2 emails left", "1 email left", "All 3 emails for this invoice"]) {
    await sendTo(invoice, "customer@example.com");
    await expect(invoice.getByText("Sent to customer@example.com.")).toBeVisible();
    await expect(invoice.getByText(left)).toBeVisible();
  }
  await expect(invoice.getByRole("button", { name: "Send email" })).toBeHidden();

  await sendTo(oldTab, "customer@example.com");
  await expect(oldTab.getByText("The email wasn’t sent.")).toBeVisible();
  await expect(oldTab.getByText("All 3 emails for this invoice")).toBeVisible();
  await visitor.close();
});

test("emails sent at the same moment cannot pass the limit", async ({ page, context }) => {
  await signIn(context, SHOPS.invoiceEmail);
  const url = await sell(page);
  const answers = await Promise.all(Array.from({ length: 5 }, () => email(page, url)));
  expect(answers.map((answer) => answer.status()).sort()).toEqual([200, 200, 200, 429, 429]);
});

test("a demo shop invoice cannot be emailed", async ({ page }) => {
  await call(page, "POST", "/auth/demo");
  const url = await sell(page);
  await page.goto(url);
  await expect(page.getByText("not a valid tax document")).toBeVisible();
  await expect(page.getByRole("button", { name: "Download PDF" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send email" })).toBeHidden();
  const refused = await email(page, url);
  expect((await refused.json()).error.code).toBe("DEMO_LOCKED");
});
