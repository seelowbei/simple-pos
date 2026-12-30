import { expect, test } from "vitest";
import { promos } from "../../mocks/handlers/promos.ts";
import { datesText, discountText, minSpendText, usesText } from "./promo-text.ts";

const promo = promos[0]!;

test.each([
  ["2026-12-01", "2026-12-31", "1 to 31 Dec 2026"],
  ["2026-11-15", "2026-12-31", "15 Nov to 31 Dec 2026"],
  ["2026-12-15", "2027-01-05", "15 Dec 2026 to 5 Jan 2027"],
  ["2026-12-25", "2026-12-25", "25 Dec 2026"],
  ["2026-01-01", null, "from 1 Jan 2026"],
  [null, "2026-12-31", "until 31 Dec 2026"],
  [null, null, null],
])("dates from %s to %s read %s", (starts_on, ends_on, text) => {
  expect(datesText({ ...promo, starts_on, ends_on })).toBe(text);
});

test("shows the discount as a percentage or an amount", () => {
  expect(discountText({ ...promo, type: "percent", value: 10 })).toBe("10% off");
  expect(discountText({ ...promo, type: "fixed", value: 200 })).toBe("$2.00 off");
});

test("shows the uses with and without a limit", () => {
  expect(usesText({ ...promo, used_count: 12, max_uses: 1000 })).toBe("12 of 1,000");
  expect(usesText({ ...promo, used_count: 0, max_uses: null })).toBe("0");
});

test("leaves out a minimum spend of zero", () => {
  expect(minSpendText({ ...promo, min_spend_cents: 1000 })).toBe("spend $10.00 or more");
  expect(minSpendText({ ...promo, min_spend_cents: 0 })).toBeNull();
});
