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
