import { afterEach, describe, expect, test } from "vitest";
import {
  addItem,
  CART_KEY,
  clearCart,
  forgetOrderKey,
  getOrderKey,
  itemCount,
  MAX_ITEMS,
  parseDiscount,
  readCart,
  setDiscount,
  setPromoCode,
  setQuantity,
  toRequest,
} from "./cart.ts";

afterEach(() => sessionStorage.clear());

test("adding an item twice makes one line of two", () => {
  addItem("kopi");
  addItem("toast");
  addItem("kopi");
  expect(readCart().lines).toEqual([
    { item_id: "kopi", qty: 2 },
    { item_id: "toast", qty: 1 },
  ]);
  expect(itemCount(readCart())).toBe(3);
});

test("a quantity of 0 removes the line and keeps the rest of the sale", () => {
  addItem("kopi");
  addItem("toast");
  setDiscount("10");
  setQuantity("kopi", 0);
  expect(readCart()).toMatchObject({ lines: [{ item_id: "toast", qty: 1 }], discount: "10" });
});

test("removing the last item also drops the discount and promo code", () => {
  addItem("kopi");
  setDiscount("10");
  setPromoCode("SAVE5");
  setQuantity("kopi", 0);
  expect(readCart()).toEqual({ lines: [], discount: "", promoCode: "", orderKey: null });
});

test("quantities stop at 999 and a sale at 50 different items", () => {
  setQuantity("item-0", 999);
  addItem("item-0");
  expect(readCart().lines[0]?.qty).toBe(999);
  for (let i = 1; i <= MAX_ITEMS; i++) addItem(`item-${i}`);
  expect(readCart().lines).toHaveLength(MAX_ITEMS);
});

test("the cart is saved in the tab without names or prices", () => {
  addItem("kopi");
  setPromoCode("save5");
  expect(JSON.parse(sessionStorage.getItem(CART_KEY)!)).toEqual({
    lines: [{ item_id: "kopi", qty: 1 }],
    discount: "",
    promoCode: "save5",
    orderKey: null,
  });
});

test.each([
  "not json",
  "null",
  "{}",
  '{"lines":[{"item_id":"kopi","qty":1.5}],"discount":"","promoCode":"","orderKey":null}',
  '{"lines":[{"item_id":"kopi","qty":0}],"discount":"","promoCode":"","orderKey":null}',
  '{"lines":[null],"discount":"","promoCode":"","orderKey":null}',
])("a saved cart that cannot be used is an empty one: %s", (saved) => {
  sessionStorage.setItem(CART_KEY, saved);
  expect(readCart().lines).toEqual([]);
});

test("removing the saved entry elsewhere empties the cart", () => {
  addItem("kopi");
  sessionStorage.removeItem(CART_KEY);
  expect(readCart().lines).toEqual([]);
});

describe("the order key", () => {
  test("stays the same while the cart does", () => {
    addItem("kopi");
    expect(getOrderKey()).toBe(getOrderKey());
  });

  test.each([
    ["an item", () => addItem("kopi")],
    ["the discount", () => setDiscount("5")],
    ["the promo code", () => setPromoCode("SAVE5")],
    ["nothing, once the order exists", forgetOrderKey],
  ])("changes with %s", (_, change) => {
    addItem("kopi");
    const key = getOrderKey();
    change();
    expect(getOrderKey()).not.toBe(key);
  });
});

test("clearing removes everything from the tab", () => {
  addItem("kopi");
  clearCart();
  expect(sessionStorage.getItem(CART_KEY)).toBeNull();
});

test.each([
  ["", 0],
  [" 10 ", 10],
  ["100", 100],
  ["101", null],
  ["10.5", null],
  ["-5", null],
  ["ten", null],
])("a discount of %j is %j", (typed, percent) => {
  expect(parseDiscount(typed)).toBe(percent);
});

test("the request has item IDs, quantities, the percentage and the code only", () => {
  addItem("kopi");
  setDiscount("10");
  setPromoCode(" save5 ");
  expect(toRequest(readCart())).toEqual({
    lines: [{ item_id: "kopi", qty: 1 }],
    discount_percent: 10,
    promo_code: "SAVE5",
  });
});
