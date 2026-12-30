/// <reference lib="dom" />
import { expect, test, type Browser, type Page } from "@playwright/test";
import { query } from "./database.ts";
import { PEOPLE, SHOPS } from "./settings.ts";
import { addItem, signIn } from "./shop.ts";

async function openAs(browser: Browser, session: string) {
  const context = await browser.newContext();
  await signIn(context, session);
  return context.newPage();
}

const tile = (page: Page, name: string) =>
  page.getByRole("main").getByRole("button", { name }).first();

const menuLinks = (page: Page) => page.getByRole("navigation", { name: "Main" }).getByRole("link");

async function switchTo(page: Page, from: string, to: string) {
  await page.getByRole("button", { name: `${from}, switch shop` }).click();
  await page.getByRole("menuitemradio", { name: to }).click();
  await expect(page.getByRole("button", { name: `${to}, switch shop` })).toBeVisible();
}

test("a cashier sells for cash, and only the owner sees who sold it", async ({ browser }) => {
  const owner = await openAs(browser, SHOPS.cashierSale);
  await addItem(owner, "Kopi beans", 2500);

  const cashier = await openAs(browser, PEOPLE.cashier.session);
  const refused: string[] = [];
  cashier.on("response", (answer) => {
    if (answer.url().includes("/api/") && !answer.ok()) refused.push(answer.url());
  });
  await cashier.goto("/");
  await expect(cashier).toHaveURL("/pos");
  await expect(menuLinks(cashier)).toHaveText(["Sell", "Account"]);

  await tile(cashier, "Kopi beans").click();
  await cashier.getByLabel("Discount %").fill("10");
  await cashier.getByRole("button", { name: "Pay $22.50" }).click();
  await expect(cashier.getByText("Ask the shop owner to set it up.")).toBeVisible();
  await cashier.getByLabel("Cash received").fill("30");
  await cashier.getByRole("button", { name: "Record cash payment" }).click();
  await expect(cashier.getByText("$7.50", { exact: true })).toBeVisible();
  await expect(cashier.getByRole("link", { name: "Open invoice" })).toBeVisible();

  for (const path of ["/orders", "/reports", "/settings", "/settings/team"]) {
    await cashier.goto(path);
    await expect(cashier).toHaveURL("/pos");
  }
  await expect(tile(cashier, "Kopi beans")).toBeVisible();
  expect(refused).toEqual([]);

  await owner.goto("/orders");
  await owner.getByRole("link", { name: "ORD-000001" }).filter({ visible: true }).click();
  await expect(owner.getByText("Sold by cashier@example.com")).toBeVisible();
});

test("a person in two shops sees only the current shop, and switching clears the cart", async ({
  browser,
}) => {
  const other = await openAs(browser, SHOPS.cashierSale);
  await addItem(other, "Teh leaves", 900);

  const page = await openAs(browser, SHOPS.twoShops);
  await addItem(page, "Own shop mug", 1200);
  await page.goto("/pos");
  await expect(tile(page, "Own shop mug")).toBeVisible();
  await expect(page.getByText("Teh leaves")).toHaveCount(0);
  await tile(page, "Own shop mug").click();
  await expect(page.getByRole("button", { name: "Pay $12.00" })).toBeEnabled();

  const secondTab = await page.context().newPage();
  await secondTab.goto("/pos");
  await tile(secondTab, "Own shop mug").click();
  await expect(secondTab.getByRole("button", { name: "Pay $12.00" })).toBeEnabled();

  await switchTo(page, "twoShops", "cashierSale");
  await expect(tile(page, "Teh leaves")).toBeVisible();
  await expect(page.getByText("Own shop mug")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "No items yet" })).toBeVisible();
  await expect(menuLinks(page)).toHaveText(["Sell", "Account"]);

  await secondTab.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(tile(secondTab, "Teh leaves")).toBeVisible();
  await expect(secondTab.getByText("Own shop mug")).toHaveCount(0);
  await expect(secondTab.getByRole("heading", { name: "No items yet" })).toBeVisible();

  await switchTo(page, "cashierSale", "twoShops");
  await expect(tile(page, "Own shop mug")).toBeVisible();
  await expect(page.getByText("Teh leaves")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "No items yet" })).toBeVisible();
});

test("an owner invites a cashier and removes them, who then deletes their account", async ({
  browser,
}) => {
  const owner = await openAs(browser, SHOPS.inviting);
  await addItem(owner, "Kaya jar", 700);
  await owner.goto("/settings/team");
  await owner.getByLabel("Google email address").fill("Invited@example.com");
  await owner.getByRole("button", { name: "Invite cashier" }).click();
  await expect(owner.getByText("Invitation sent to invited@example.com.")).toBeVisible();
  await owner.getByLabel("Google email address").fill("invited@example.com");
  await owner.getByRole("button", { name: "Invite cashier" }).click();
  await expect(owner.getByText("This address already has an invitation.")).toBeVisible();

  const person = await openAs(browser, PEOPLE.invited.session);
  await person.goto("/");
  await expect(person.getByRole("heading", { name: "Join inviting as a cashier?" })).toBeVisible();
  await person.getByRole("button", { name: "Join inviting" }).click();
  await expect(person).toHaveURL("/pos");
  await expect(tile(person, "Kaya jar")).toBeVisible();

  await owner.reload();
  await owner.getByRole("button", { name: "Remove invited@example.com" }).click();
  await owner.getByRole("button", { name: "Remove cashier" }).click();
  await expect(owner.getByText("invited@example.com was removed.")).toBeVisible();

  await tile(person, "Kaya jar").click();
  await expect(person.getByRole("heading", { name: "You’re not in a shop" })).toBeVisible();
  await expect(person.getByText("You no longer have access to inviting.")).toBeVisible();
  await expect(person).toHaveURL("/start");

  await person.getByRole("button", { name: "Delete account" }).click();
  await person.getByLabel("Type DELETE to confirm").fill("DELETE");
  await person.getByRole("button", { name: "Delete account permanently" }).click();
  await expect(person.getByText("Your account was deleted.")).toBeVisible();
  expect(query("SELECT id FROM users WHERE email = 'invited@example.com'")).toEqual([]);
});

test("a visitor tries the demo as a cashier", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Try it as a cashier" }).click();
  await expect(page).toHaveURL("/pos");
  await expect(menuLinks(page)).toHaveText(["Sell", "Account"]);
  await page.goto("/settings/account");
  await expect(page.getByText("This account can’t be changed.")).toBeVisible();
});
