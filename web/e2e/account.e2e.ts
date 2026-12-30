import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { query } from "./database.ts";
import { PORT, SHOPS } from "./settings.ts";
import { addItem, call, payCash, signIn } from "./shop.ts";

test("an owner deletes the account, with its orders, invoices and photos", async ({
  context,
  page,
}) => {
  await signIn(context, SHOPS.account);
  const item = await (await addItem(page, "Kaya toast", 500)).json();
  const upload = await page.request.put(`/api/items/${item.id}/image`, {
    headers: { Origin: `http://localhost:${PORT}`, "Content-Type": "image/jpeg" },
    data: readFileSync(join(import.meta.dirname, "photo.jpg")),
  });
  expect(upload.ok()).toBe(true);
  const order = await call(page, "POST", "/orders", {
    lines: [{ item_id: item.id, qty: 1 }],
    discount_percent: 0,
    promo_code: null,
  });
  await payCash(page, order.id, 500);
  await page.goto(`/done/${order.id}`);
  const invoice = await page.getByRole("link", { name: "Open invoice" }).getAttribute("href");

  await page.goto("/settings/account");
  await page.getByRole("button", { name: "Delete account" }).click();
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  await page.getByRole("button", { name: "Delete account permanently" }).click();
  await expect(page.getByText("Your account was deleted.")).toBeVisible();

  expect((await context.cookies()).map((cookie) => cookie.name)).not.toContain("session");
  const [left] = query(`
    SELECT (SELECT COUNT(*) FROM owners WHERE id = 'account') AS owners,
      (SELECT COUNT(*) FROM users WHERE id = 'user-account') AS users,
      (SELECT COUNT(*) FROM member_sessions WHERE user_id = 'user-account') AS sessions,
      (SELECT COUNT(*) FROM items WHERE owner_id = 'account') AS items,
      (SELECT COUNT(*) FROM orders WHERE owner_id = 'account') AS orders,
      (SELECT COUNT(*) FROM order_lines WHERE order_id = '${order.id}') AS lines,
      (SELECT COUNT(*) FROM invoices WHERE owner_id = 'account') AS invoices`);
  expect(left).toEqual({
    owners: 0,
    users: 0,
    sessions: 0,
    items: 0,
    orders: 0,
    lines: 0,
    invoices: 0,
  });

  await page.goto(invoice!);
  await page.reload();
  await expect(page.getByRole("heading", { name: "We can’t find that invoice" })).toBeVisible();
});

test("signing out everywhere ends the session on another device", async ({ browser }) => {
  const otherSession = "end-to-end-other-device";
  const hash = createHash("sha256").update(otherSession).digest("hex");
  query(`
    INSERT INTO member_sessions (id_hash, user_id, shop_id, expires_at)
      VALUES ('${hash}', 'user-twoDevices', 'twoDevices', '2100-01-01T00:00:00Z')`);
  const [here, there] = await Promise.all([browser.newContext(), browser.newContext()]);
  await signIn(here, SHOPS.twoDevices);
  await signIn(there, otherSession);
  const page = await here.newPage();
  const otherPage = await there.newPage();
  await otherPage.goto("/orders");
  await expect(otherPage.getByRole("heading", { name: "Orders" }).first()).toBeVisible();

  await page.goto("/settings/account");
  await page.getByRole("button", { name: "Sign out everywhere" }).click();
  await expect(page.getByText("You’re signed out on every device.")).toBeVisible();
  expect((await here.cookies()).map((cookie) => cookie.name)).not.toContain("session");

  await otherPage.getByRole("link", { name: "Items" }).click();
  await expect(otherPage.getByText("You’ve been signed out.")).toBeVisible();
  await expect(otherPage).toHaveURL("/login");
  expect(query("SELECT * FROM member_sessions WHERE user_id = 'user-twoDevices'")).toEqual([]);

  await page.goto("/pos");
  await expect(page).toHaveURL("/login");
});
