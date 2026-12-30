import { afterEach, expect, test, vi } from "vitest";
import { invoice, invoices } from "../../mocks/handlers/invoice.ts";
import { buildInvoicePdf } from "./invoice-pdf.ts";
import type { Invoice } from "./invoice-text.ts";

const toText = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");

async function inflate(data: string): Promise<string> {
  const bytes = Uint8Array.from(data, (char) => char.charCodeAt(0));
  const stream = new Response(bytes).body!.pipeThrough(new DecompressionStream("deflate"));
  return toText(new Uint8Array(await new Response(stream).arrayBuffer()));
}

async function readPages(source: Invoice): Promise<string[][]> {
  const file = toText(new Uint8Array(await buildInvoicePdf(source).arrayBuffer()));
  expect(file.startsWith("%PDF-")).toBe(true);
  const streams = [...file.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)];
  const contents = await Promise.all(streams.map(([, data]) => inflate(data).catch(() => "")));
  return contents
    .filter((content) => content.includes(" Tj"))
    .map((content) =>
      [...content.matchAll(/\((.*)\) Tj/g)].map(([, text]) => text.replace(/\\(.)/g, "$1")),
    );
}

afterEach(() => {
  vi.restoreAllMocks();
});

test("the PDF has everything a tax invoice needs", async () => {
  const pages = await readPages(invoice);
  expect(pages).toHaveLength(1);
  expect(pages[0]).toEqual(
    expect.arrayContaining([
      "Tiong Lane Cafe",
      "1 Example Lane, Singapore 000001",
      "GST reg. no. M0-0000000-0",
      "Tax invoice",
      "INV-001048",
      "29 Dec 2026, 4:12 pm",
      "Curry puff",
      "3",
      "$2.20",
      "$6.60",
      "Subtotal",
      "Discount 10%",
      "-$1.65",
      "Promo WELCOME2",
      "-$2.00",
      "$12.85",
      "Includes GST 9%",
      "$1.06",
      "Paid by cash",
      "Price payable includes GST.",
    ]),
  );
  expect(pages.flat().join(" ")).not.toContain("Demo");
});

test("the PDF of a shop without GST does not mention it", async () => {
  const text = (await readPages(invoices["mock-no-gst"])).flat();
  expect(text).toContain("Paid by PayNow");
  expect(text.join(" ")).not.toMatch(/GST|tax invoice/i);
});

test("the PDF lists refunds and keeps the original total", async () => {
  const text = (await readPages(invoices["mock-refunded"])).flat();
  expect(text).toEqual(
    expect.arrayContaining(["$12.85", "Refund, 29 Dec 2026, 4:30 pm", "-$1.71", "-$0.14"]),
  );
});

test("a long demo shop invoice is marked as a demo on every page and loses no items", async () => {
  const lines = invoices["mock-long"].lines.slice(2);
  const pages = await readPages({
    ...invoices["mock-long"],
    shop_name: "Kopitiam",
    is_demo_shop: true,
    lines,
  });
  expect(pages.length).toBeGreaterThan(1);
  for (const [index, page] of pages.entries()) {
    expect(page).toContain("Demo: not a valid tax document");
    expect(page).toContain(`INV-001048, page ${index + 1} of ${pages.length}`);
  }
  expect(pages.flat().filter((text) => text === "$1.00")).toHaveLength(lines.length);
});

test("text outside the built-in font is drawn as an image", async () => {
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const fillText = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    measureText: (text: string) => ({ width: text.length * 10 }),
    fillText,
    canvas: { toDataURL: () => png },
  } as unknown as null);

  const text = (await readPages({ ...invoice, shop_name: "好味道" })).flat();
  expect(fillText).toHaveBeenCalledExactlyOnceWith("好味道", 0, expect.any(Number));
  expect(text).toContain("Kopi O");
});
