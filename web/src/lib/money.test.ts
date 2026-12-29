import { expect, test } from "vitest";
import { formatCents } from "./money.ts";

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
