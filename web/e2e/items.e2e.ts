import { expect, test } from "@playwright/test";
import { SHOPS } from "./settings.ts";
import { signIn } from "./shop.ts";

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
