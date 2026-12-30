import { expect, test, type Page } from "@playwright/test";
import { SHOPS } from "./settings.ts";
import { addItem, openDemo, signIn, startPayNow } from "./shop.ts";

/** Do what makes a PayNow QR, and return the text in the QR. */
async function qrFrom(page: Page, action: Promise<void>): Promise<string> {
  const [answer] = await Promise.all([page.waitForResponse(/\/pay\/paynow$/), action]);
  return (await answer.json()).qr_data;
}

async function scan(page: Page, qr: string, query: string) {
  expect((await page.request.get(`${qr}?${query}`)).status()).toBe(200);
}

const invoiceLink = (page: Page) => page.getByRole("link", { name: "Open invoice" });

test("a shop saves its PayNow details and takes a payment with its own QR", async ({
  page,
  context,
}) => {
  await signIn(context, SHOPS.ownQr);
  await addItem(page, "Rental deposit", 4000);

  await page.goto("/settings/payments");
  await page.getByLabel("Pay to").selectOption("uen");
  await page.getByLabel("UEN", { exact: true }).fill("00000000X");
  await page.getByLabel("Display name").fill("Test Kopi & Co.");
  await page.getByLabel("This is my own mobile number or UEN").check();
  await page.getByRole("button", { name: "Save PayNow details" }).click();
  await expect(page.getByRole("img", { name: /^Preview/ })).toBeVisible();
  await expect(page.getByText("Demo: do not pay")).toBeHidden();

  const qr = await qrFrom(page, startPayNow(page, "Rental deposit"));
  expect(qr).toContain("SG.PAYNOW");
  expect(qr).toContain("540540.00");
  expect(qr).toContain("ORD-000001");
  await expect(page.getByRole("img", { name: "The shop’s own PayNow QR" })).toBeVisible();
  await expect(page.getByText("Demo: do not pay")).toBeHidden();
  await page.getByRole("button", { name: "Payment received" }).click();
  await expect(page.getByText("$40.00 paid")).toBeVisible();
  await expect(invoiceLink(page)).toBeVisible();
});

test("the demo shop offers three methods, and Stripe payments complete orders", async ({
  page,
}) => {
  await openDemo(page);
  await addItem(page, "Stripe jam", 850);
  const startStripe = () => startPayNow(page, "Stripe jam", "Stripe PayNow");

  await test.step("SG PayNow shows the labelled QR, and Stripe can still be chosen", async () => {
    const qr = await qrFrom(page, startPayNow(page, "Stripe jam", "SG PayNow"));
    expect(qr).toContain("SG.PAYNOW");
    await expect(page.getByText("Demo: do not pay")).toBeVisible();
    await expect(page.getByRole("tab")).toHaveText(["Cash", "SG PayNow", "Stripe PayNow"]);
    await page.getByRole("tab", { name: "Stripe PayNow" }).click();
    const stripeQr = page.getByRole("button", { name: "No transfer arrived" }).click();
    await scan(page, await qrFrom(page, stripeQr), "result=paid");
    await expect(invoiceLink(page)).toBeVisible();
  });

  await test.step("the webhook marks an order paid", async () => {
    await scan(page, await qrFrom(page, startStripe()), "result=paid");
    await expect(invoiceLink(page)).toBeVisible();
  });

  await test.step("Check payment marks an order paid without the webhook", async () => {
    const qr = await qrFrom(page, startStripe());
    await scan(page, qr, "result=paid&webhook=off");
    await page.getByRole("button", { name: "Check payment" }).click();
    await expect(invoiceLink(page)).toBeVisible();
  });

  await test.step("a failed payment can be tried again with a new QR", async () => {
    await scan(page, await qrFrom(page, startStripe()), "result=failed");
    await expect(page.getByText("The payment didn’t go through")).toBeVisible();
    const newQr = await qrFrom(page, page.getByRole("button", { name: "New QR" }).click());
    await scan(page, newQr, "result=paid");
    await expect(invoiceLink(page)).toBeVisible();
  });

  await test.step("taking cash closes the Stripe payment first", async () => {
    const qr = await qrFrom(page, startStripe());
    await expect(page.getByText("Waiting for payment")).toBeVisible();
    await page.getByRole("tab", { name: "Cash" }).click();
    await page.getByLabel("Cash received").fill("10");
    await page.getByRole("button", { name: "Record cash payment" }).click();
    await expect(invoiceLink(page)).toBeVisible();
    await expect(page.getByText("$1.50", { exact: true })).toBeVisible();
    const payment = await page.request.get(qr.replace("/scan/", "/v1/payment_intents/"));
    expect(await payment.json()).toMatchObject({ status: "canceled" });
  });
});
