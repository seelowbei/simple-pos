import { expect, test } from "vitest";
import { formatCents, parseCents } from "./money.ts";

test.each([
  [0, "$0.00"],
  [5, "$0.05"],
  [1285, "$12.85"],
  [-165, "−$1.65"],
  [292900, "$2,929.00"],
])("formats %i cents as %s", (cents, text) => {
  expect(formatCents(cents)).toBe(text);
});

test("rejects amounts that are not whole cents", () => {
  expect(() => formatCents(12.5)).toThrow(RangeError);
});

test.each([
  ["5.50", 550],
  ["$5.50", 550],
  [" 5.5 ", 550],
  ["5", 500],
  [".05", 5],
  ["1.10", 110],
  ["$1,000.00", 100_000],
  ["0", 0],
])("reads %j as %i cents", (text, cents) => {
  expect(parseCents(text)).toBe(cents);
});

test.each(["", "$", ".", "5.5.0", "5.505", "-5", "1,00", "1e3", "five", "9".repeat(20)])(
  "does not read %j as an amount",
  (text) => {
    expect(parseCents(text)).toBeNull();
  },
);
