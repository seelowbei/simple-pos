import { expect, test } from "vitest";
import { readNewPromo, readTerms, type PromoDraft } from "./promo-form.ts";

const draft: PromoDraft = {
  code: "KOPI10",
  type: "percent",
  value: "10",
  firstDay: "",
  lastDay: "",
  maxUses: "",
  minSpend: "",
};

const errorsOf = (changes: Partial<PromoDraft>, taken: string[] = []) =>
  readNewPromo({ ...draft, ...changes }, taken).errors;

test("empty optional fields mean no code, no limit, no dates and no minimum", () => {
  expect(readNewPromo({ ...draft, code: " " }, ["KOPI10"]).fields).toEqual({
    code: null,
    type: "percent",
    value: 10,
    max_uses: null,
    starts_on: null,
    ends_on: null,
    min_spend_cents: 0,
  });
});

test("sends amounts as whole cents and the code in upper case", () => {
  const filled = {
    code: " kopi2 ",
    type: "fixed",
    value: "2.50",
    firstDay: "2027-01-01",
    lastDay: "2027-01-01",
    maxUses: "100",
    minSpend: "$1,000",
  } as const;
  expect(readNewPromo(filled, []).fields).toEqual({
    code: "KOPI2",
    type: "fixed",
    value: 250,
    max_uses: 100,
    starts_on: "2027-01-01",
    ends_on: "2027-01-01",
    min_spend_cents: 100_000,
  });
});

test.each(["AB", "A".repeat(21), "KOPI-10", "KOPI 10"])("refuses the code %s", (code) => {
  expect(errorsOf({ code })).toEqual({ code: "Use 3 to 20 letters and digits." });
});

test("refuses a code the shop already has, in any case", () => {
  expect(errorsOf({ code: "kopi10" }, ["KOPI10"])).toEqual({
    code: "You already have this code. Use another one.",
  });
});

test.each(["", "0", "101", "10.5", "ten"])("refuses %s percent", (value) => {
  expect(errorsOf({ value })).toEqual({ value: "Enter a whole number from 1 to 100." });
});

test.each([
  ["", "Enter an amount, such as 2.00."],
  ["2.555", "Enter an amount, such as 2.00."],
  ["0", "Enter an amount from $0.01 to $10,000.00."],
  ["10000.01", "Enter an amount from $0.01 to $10,000.00."],
])("refuses an amount of '%s'", (value, error) => {
  expect(errorsOf({ type: "fixed", value })).toEqual({ value: error });
});

test("refuses a last day before the first day", () => {
  expect(errorsOf({ firstDay: "2027-01-02", lastDay: "2027-01-01" })).toEqual({
    lastDay: "Choose the first day or a later one.",
  });
});

test.each(["0", "1.5", "1000001"])("refuses a use limit of %s", (maxUses) => {
  expect(errorsOf({ maxUses })).toEqual({ maxUses: "Enter a whole number from 1 to 1,000,000." });
});

test("the use limit can equal the uses so far, but not be lower", () => {
  expect(readTerms({ ...draft, maxUses: "12" }, 12).fields?.max_uses).toBe(12);
  expect(readTerms({ ...draft, maxUses: "11" }, 12).errors).toEqual({
    maxUses: "Enter 12 or more. Uses so far: 12.",
  });
});

test("refuses a minimum spend that is not an amount or is too high", () => {
  expect(errorsOf({ minSpend: "ten" })).toEqual({ minSpend: "Enter an amount, such as 10.00." });
  expect(errorsOf({ minSpend: "10000.01" })).toEqual({ minSpend: "Enter $10,000.00 or less." });
});
