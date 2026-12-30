import { expect, test, type Page } from "@playwright/test";
import { PORT, SHOPS } from "./settings.ts";
import { call, payCash, registerForGst, signIn } from "./shop.ts";

/** The example in docs/spec/business-rules.md: $50.00, less 10% and $5.00, is $40.00. */
async function sellExample(page: Page) {
  const beans = await call(page, "POST", "/items", { name: "Kopi beans", price_cents: 1500 });
  const cup = await call(page, "POST", "/items", { name: "Enamel cup", price_cents: 2000 });
  const { code } = await call(page, "POST", "/promos", { type: "fixed", value: 500 });
  const lines = [
    { item_id: beans.id, qty: 2 },
    { item_id: cup.id, qty: 1 },
  ];
  const cart = { lines, discount_percent: 10, promo_code: code };
  const { id } = await call(page, "POST", "/orders", cart);
  return payCash(page, id, 5000);
}

const openRefund = (page: Page) => page.getByRole("link", { name: "Refund items" }).click();
const addOne = (page: Page, item: string) =>
  page.getByRole("button", { name: `Add one ${item}` }).click();

test.beforeEach(async ({ context, page }) => {
  await signIn(context, SHOPS.refunds);
  await registerForGst(page);
});

test("part refunds of a discounted order add up to what the customer paid", async ({ page }) => {
  const order = await sellExample(page);

  await page.goto("/orders");
  await page.getByRole("row").getByRole("link", { name: order.order_no }).click();
  await openRefund(page);
  await addOne(page, "Kopi beans");
  await expect(page.getByText("Includes GST $0.99")).toBeVisible();
  await page.getByRole("button", { name: "Refund $12.00 in cash" }).click();
  await expect(page.getByText("Enter a reason.")).toBeVisible();
  await page.getByLabel("Reason").fill("Wrong item");
  await page.getByRole("button", { name: "Refund $12.00 in cash" }).click();
  const row = page.getByRole("row").filter({ hasText: order.order_no });
  await expect(row).toContainText("Part refunded");

  await openRefund(page);
  await addOne(page, "Kopi beans");
  await expect(page.getByRole("button", { name: "Add one Kopi beans" })).toBeDisabled();
  await addOne(page, "Enamel cup");
  await page.getByLabel("Reason").fill("Changed their mind");
  await page.getByRole("button", { name: "Refund $28.00 in cash" }).click();
  await expect(page.getByText("Total refunded")).toBeVisible();
  await expect(row).toContainText("Refunded");
  await expect(page.getByRole("link", { name: "Refund items" })).toBeHidden();

  await page.goto(order.invoice.url);
  const invoice = page.getByRole("article");
  await expect(invoice.getByRole("heading", { name: "Tax invoice" })).toBeVisible();
  for (const amount of ["$40.00", "$3.30", "−$12.00", "−$0.99", "−$28.00", "−$2.31"]) {
    await expect(invoice.getByText(amount, { exact: true })).toBeVisible();
  }
});

test("a cashier cannot refund what another cashier just refunded", async ({ page, context }) => {
  const order = await sellExample(page);
  const other = await context.newPage();
  for (const cashier of [page, other]) {
    await cashier.goto(`/orders?order=${order.id}&view=refund`);
    await addOne(cashier, "Kopi beans");
    await cashier.getByLabel("Reason").fill("Wrong item");
    await expect(cashier.getByRole("button", { name: "Refund $12.00 in cash" })).toBeEnabled();
  }
  await addOne(page, "Kopi beans");
  await page.getByRole("button", { name: "Refund $24.00 in cash" }).click();
  await expect(page.getByText("Refunded $24.00 in cash").last()).toBeVisible();

  await other.getByRole("button", { name: "Refund $12.00 in cash" }).click();
  await expect(other.getByText("These items may already be refunded.")).toBeVisible();
  expect((await call(page, "GET", `/orders/${order.id}`)).refunded_cents).toBe(2400);
});

test("refunds sent at the same moment cannot return an item twice", async ({ page }) => {
  const { id, lines } = await sellExample(page);
  const cup = lines.find(({ name }: { name: string }) => name === "Enamel cup");
  const answers = await Promise.all(
    Array.from({ length: 4 }, () =>
      page.request.post(`/api/orders/${id}/refunds`, {
        headers: { Origin: `http://localhost:${PORT}`, "Idempotency-Key": crypto.randomUUID() },
        data: { lines: [{ line_id: cup.id, qty: 1 }], reason: "Broken", expected_cents: 1600 },
      }),
    ),
  );
  expect(answers.filter((answer) => answer.status() === 201)).toHaveLength(1);
  expect((await call(page, "GET", `/orders/${id}`)).refunded_cents).toBe(1600);
});
