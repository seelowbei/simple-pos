import { expect, test, type Page } from "@playwright/test";
import { PORT, SHOPS } from "./settings.ts";
import { addItem, signIn } from "./shop.ts";

const headers = { Origin: `http://localhost:${PORT}` };
const payButton = (page: Page) => page.getByRole("button", { name: /^Pay \$/ });
const savedUse = (page: Page, code: string) =>
  page.getByRole("row").filter({ has: page.getByRole("link", { name: code }) });

async function startSale(page: Page, code: string) {
  await page.goto("/pos");
  await page.getByRole("main").getByRole("button", { name: "Kaya toast" }).first().click();
  await page.getByLabel("Promo code").fill(code);
}

test.beforeEach(async ({ context }) => signIn(context, SHOPS.promos));

test("a shop creates a promo code, and a sale takes it off after the discount", async ({
  page,
}) => {
  await addItem(page, "Kaya toast", 1000);
  await page.goto("/promos");
  await page.getByRole("button", { name: "New promo code" }).click();
  await page.getByLabel("Code (optional)").fill("kopi10");
  await page.getByLabel("Percent off").fill("10");
  await page.getByLabel("Min. spend").fill("5");
  await page.getByRole("button", { name: "Create code" }).click();
  await expect(page.getByText("KOPI10 created.")).toBeVisible();

  await startSale(page, "kopi10");
  await page.getByLabel("Discount").fill("20");
  await page.getByRole("button", { name: "Pay $7.20" }).click();
  await expect(page.getByText("KOPI10")).toBeVisible();
  await page.getByLabel("Cash received").fill("10");
  await page.getByRole("button", { name: "Record cash payment" }).click();
  const link = await page.getByRole("link", { name: "Open invoice" }).getAttribute("href");
  await page.goto(link!);
  await expect(page.getByText("Promo KOPI10")).toBeVisible();
  await expect(page.getByText("−$0.80")).toBeVisible();

  await page.goto("/promos");
  await expect(savedUse(page, "KOPI10")).toContainText("10% off");
  await expect(savedUse(page, "KOPI10").getByRole("cell").nth(2)).toHaveText("1");
});

test("two sales cannot both take a code's last use", async ({ page, context }) => {
  await addItem(page, "Kaya toast", 1000);
  await page.goto("/promos");
  await page.getByRole("button", { name: "New promo code" }).click();
  await page.getByLabel("Code (optional)").fill("LAST1");
  await page.getByLabel("Type").selectOption("fixed");
  await page.getByLabel("Amount off").fill("4.00");
  await page.getByLabel("Use limit").fill("1");
  await page.getByRole("button", { name: "Create code" }).click();
  await expect(page.getByText("LAST1 created.")).toBeVisible();

  const other = await context.newPage();
  await Promise.all([startSale(page, "LAST1"), startSale(other, "LAST1")]);
  await expect(payButton(other)).toHaveText("Pay $6.00");
  await page.getByRole("button", { name: "Pay $6.00" }).click();
  await expect(page).toHaveURL(/\/pay\//);

  await payButton(other).click();
  await expect(other.getByText("This code has reached its limit.")).toBeVisible();
  await expect(other).toHaveURL(/\/pos/);

  await page.getByRole("button", { name: "Cancel and edit cart" }).click();
  await expect(page).toHaveURL(/\/pos/);
  await other.reload();
  await other.getByRole("button", { name: "Pay $6.00" }).click();
  await expect(other).toHaveURL(/\/pay\//);

  await page.goto("/promos");
  await expect(savedUse(page, "LAST1")).toContainText("Used up");
  await expect(savedUse(page, "LAST1")).toContainText("1 of 1");
});

test("orders sent at the same moment cannot pass a code's use limit", async ({ page }) => {
  await addItem(page, "Kaya toast", 1000);
  const [item] = await (await page.request.get("/api/items")).json();
  const promo = { code: "RUSH2", type: "fixed", value: 100, max_uses: 2 };
  expect((await page.request.post("/api/promos", { headers, data: promo })).status()).toBe(201);

  const answers = await Promise.all(
    Array.from({ length: 6 }, () =>
      page.request.post("/api/orders", {
        headers: { ...headers, "Idempotency-Key": crypto.randomUUID() },
        data: { lines: [{ item_id: item.id, qty: 1 }], promo_code: "RUSH2" },
      }),
    ),
  );

  expect(answers.map((answer) => answer.status()).sort()).toEqual([201, 201, 422, 422, 422, 422]);
  const refused = answers.filter((answer) => answer.status() === 422);
  for (const answer of refused) expect((await answer.json()).error.code).toBe("PROMO_USED_UP");
});
