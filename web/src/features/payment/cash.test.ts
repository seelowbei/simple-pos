import { expect, test } from "vitest";
import { cashError, pressKeypad, quickAmounts, retype } from "./cash.ts";

test.each([
  [1285, [1500, 2000, 5000]],
  [320, [500, 1000, 5000]],
  [4000, [5000, 10_000]],
  [50_000, []],
])("quick amounts for %i cents are the next round sums", (total, amounts) => {
  expect(quickAmounts(total)).toEqual(amounts);
});

test("the keypad fills in cents from the right", () => {
  const press = (keys: string[]) => keys.reduce(pressKeypad, "");
  expect(press(["2", "0"])).toBe("0.20");
  expect(press(["2", "0", "00"])).toBe("20.00");
  expect(press(["2", "0", "00", "delete"])).toBe("2.00");
  expect(press(["2", "delete"])).toBe("");
  expect(press(["0", "00"])).toBe("");
});

test("the keypad stops at the most the server accepts", () => {
  expect(pressKeypad("10,000.00", "0")).toBe("10,000.00");
  expect(pressKeypad("999.99", "9")).toBe("9,999.99");
});

test("a real keyboard edits the same digits", () => {
  expect(retype("$20.005", "20.00")).toBe("200.05");
  expect(retype("$20.0", "20.00")).toBe("2.00");
});

test.each([
  ["", undefined],
  ["20", undefined],
  ["twenty", "Enter an amount, such as 20 or 20.50."],
  ["10000.01", "Enter at most $10,000.00."],
])("typing %j gives the error %j", (text, error) => {
  expect(cashError(text)).toBe(error);
});
