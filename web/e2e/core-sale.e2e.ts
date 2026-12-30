/// <reference lib="dom" />
import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import { OWNER_SESSION } from "./settings.ts";

async function addPhoto(page: Page) {
  await page.getByLabel("Photo file").setInputFiles(join(import.meta.dirname, "photo.jpg"));
  await page.getByRole("button", { name: "Use photo" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
}

test("a new owner sells an item for cash, and the customer opens the invoice", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  await context.addCookies([{ name: "session", value: OWNER_SESSION, url: baseURL }]);

  await page.goto("/settings");
  await page.getByLabel("Shop name").fill("Test Kopi & Co.");
  await page.getByLabel("Address").fill("1 Example Street, Singapore 000001");
  await page.getByLabel("This shop is GST-registered").check();
  await page.getByLabel("GST registration number").fill("M00000000X");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();

  await page.goto("/pos");
  await expect(page.getByText("Add your first item")).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Add item" }).click();
  await page.getByRole("button", { name: "Add item" }).first().click();
  await addPhoto(page);
  await page.getByLabel("Name", { exact: true }).fill("Kopi beans");
  await page.getByLabel("Price, including GST").fill("25.00");
  await page.getByRole("button", { name: "Save item" }).click();
  await expect(page.getByRole("link", { name: /Kopi beans/ })).toBeVisible();

  await page.goto("/pos");
  const tile = page.getByRole("button", { name: /Kopi beans/ }).first();
  await expect(tile.locator('img[src^="/api/images/"]')).not.toHaveJSProperty("naturalWidth", 0);
  await tile.click();
  await tile.click();
  await page.getByLabel("Discount %").fill("20");
  await expect(page.getByText("Includes GST $3.30")).toBeVisible();
  await page.getByRole("button", { name: "Pay $40.00" }).click();

  await page.getByRole("tab", { name: "Cash" }).click();
  await page.getByLabel("Cash received").fill("50");
  await page.getByRole("button", { name: "Record cash payment" }).click();
  await expect(page.getByText("Change to give")).toBeVisible();
  await expect(page.getByText("$10.00", { exact: true })).toBeVisible();
  const invoiceUrl = await page.getByRole("link", { name: "Open invoice" }).getAttribute("href");

  const visitor = await browser.newContext();
  const invoice = await visitor.newPage();
  await invoice.goto(invoiceUrl!);
  const checkInvoice = async () => {
    const document = invoice.getByRole("article");
    await expect(document.getByRole("heading", { name: "Test Kopi & Co." })).toBeVisible();
    await expect(document.getByText("INV-000001")).toBeVisible();
    await expect(document).not.toContainText("Demo");
    await expect(document).toContainText("$25.00 each");
    await expect(document).toContainText("$40.00");
    await expect(document).toContainText("$3.30");
  };
  await checkInvoice();

  await page.goto("/items");
  await page.getByRole("link", { name: /Kopi beans/ }).click();
  await page.getByLabel("Price, including GST").fill("99.00");
  await page.getByRole("button", { name: "Save item" }).click();
  await expect(page.getByText("$99.00").filter({ visible: true })).toBeVisible();
  await invoice.reload();
  await checkInvoice();
  await visitor.close();
});

test("an SVG photo with no width or height keeps the part chosen in the crop", async ({
  page,
  context,
  baseURL,
}) => {
  await context.addCookies([{ name: "session", value: OWNER_SESSION, url: baseURL }]);
  await page.goto("/items");
  await page.getByRole("button", { name: "Add item" }).first().click();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320">
    <path fill="red" d="M0 0h320v320H0z"/><path fill="blue" d="M160 160h160v160H160z"/></svg>`;
  await page
    .getByLabel("Photo file")
    .setInputFiles({ name: "photo.svg", mimeType: "image/svg+xml", buffer: Buffer.from(svg) });
  await page.getByRole("button", { name: "Use photo" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  const preview = page.getByRole("complementary").locator('img[src^="blob:"]');
  await expect(preview).toHaveJSProperty("naturalWidth", 320);
  const isBlue = await preview.evaluate((image: HTMLImageElement) => {
    const drawing = new OffscreenCanvas(320, 320).getContext("2d")!;
    drawing.drawImage(image, 0, 0);
    return [140, 180].map((at) => {
      const [red, , blue] = drawing.getImageData(at, at, 1, 1).data;
      return blue! > red!;
    });
  });
  expect(isBlue).toEqual([false, true]);
});

test("a visitor opens the demo shop and takes a cash sale", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Try the demo" }).click();
  await expect(page).toHaveURL("/pos");
  await page.getByRole("main").getByRole("listitem").first().getByRole("button").click();
  await page.getByRole("button", { name: /^Pay \$/ }).click();
  await page.getByRole("tab", { name: "Cash" }).click();
  await page.getByLabel("Cash received").fill("50");
  await page.getByRole("button", { name: "Record cash payment" }).click();
  await expect(page.getByRole("link", { name: "Open invoice" })).toBeVisible();
});
