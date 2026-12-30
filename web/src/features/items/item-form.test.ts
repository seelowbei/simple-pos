import { expect, test } from "vitest";
import { readDraft } from "./item-form.ts";

const draft = { name: "Kopi O", sku: "DR-01", price: "1.60" };

test("trims the text and sends whole cents", () => {
  expect(readDraft({ name: " Kopi O ", sku: " DR-01 ", price: "$1.60" })).toEqual({
    fields: { name: "Kopi O", sku: "DR-01", price_cents: 160 },
  });
});

test("an empty SKU is null", () => {
  expect(readDraft({ ...draft, sku: "  " }).fields?.sku).toBeNull();
});

test.each(["0", "0.00", "0.01", "1000", "$1,000.00"])("accepts a price of %s", (price) => {
  expect(readDraft({ ...draft, price }).errors).toBeUndefined();
});

test.each(["1000.01"])("refuses a price of %s", (price) => {
  expect(readDraft({ ...draft, price }).errors).toEqual({
    price: "Enter a price from $0.00 to $1,000.00.",
  });
});

test("an empty price is not free", () => {
  expect(readDraft({ ...draft, price: "" }).errors).toEqual({
    price: "Enter a price, such as 5.50.",
  });
});

test("counts characters the way the API does", () => {
  expect(readDraft({ ...draft, name: "🍜".repeat(100) }).errors).toBeUndefined();
  expect(readDraft({ ...draft, name: "a".repeat(101), sku: "a".repeat(51) }).errors).toEqual({
    name: "Use 100 characters or fewer.",
    sku: "Use 50 characters or fewer.",
  });
});
