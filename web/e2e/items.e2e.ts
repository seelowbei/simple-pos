import { expect, test } from "@playwright/test";
import { SHOPS } from "./settings.ts";
import { addItem, call, signIn } from "./shop.ts";

test.beforeEach(({ context }) => signIn(context, SHOPS.items));

test("a shop confirms a $0 item, sells it and gets an invoice", async ({ page }) => {
  await page.goto("/items");
  await page.getByRole("button", { name: "Add item" }).first().click();
  await page.getByLabel("Name", { exact: true }).fill("Tap water");
  await page.getByLabel("Price", { exact: true }).fill("0");
  await page.getByRole("button", { name: "Save item" }).click();
  await page.getByRole("button", { name: "Change price" }).click();
  await expect(page.getByLabel("Price", { exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Save item" }).click();
  await page.getByRole("button", { name: "Save at $0.00" }).click();
  await expect(page.getByRole("link", { name: /Tap water/ })).toBeVisible();

  await page.goto("/pos");
  await page
    .getByRole("button", { name: /Tap water/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Pay $0.00" }).click();
  await expect(page.getByRole("link", { name: "Open invoice" })).toBeVisible();
});

test("items added at the same moment cannot pass the limit", async ({ page }) => {
  const active = (await call(page, "GET", "/items")).filter(
    (item: { active: boolean }) => item.active,
  );
  for (let count = active.length; count < 98; count += 1) await addItem(page, "Kopi", 160);

  const answers = await Promise.all(Array.from({ length: 6 }, () => addItem(page, "Teh", 160)));

  expect(answers.map((answer) => answer.status()).sort()).toEqual([201, 201, 429, 429, 429, 429]);
  await page.goto("/items");
  await expect(page.getByText("The shop is full.")).toBeVisible();

  const [item] = await call(page, "GET", "/items");
  await call(page, "DELETE", `/items/${item.id}`);
  expect((await addItem(page, "Teh", 160)).status()).toBe(201);
});
