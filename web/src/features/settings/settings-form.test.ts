import { expect, test } from "vitest";
import { toUpdate, toValues, validate, type SettingsValues } from "./settings-form.ts";

const values: SettingsValues = {
  shopName: "Tiong Lane Cafe",
  shopAddress: "1 Example Lane",
  gstRegistered: true,
  gstRegNo: "M0-0000000-0",
  gstRate: "9",
  maxDiscount: "20",
};

test.each([
  ["9", 900],
  ["8.5", 850],
  ["8.05", 805],
  ["0.07", 7],
  ["0", 0],
  ["100", 10_000],
])("a GST rate of %s%% is %i basis points, and back", (gstRate, gst_rate_bp) => {
  expect(validate({ ...values, gstRate })).toEqual({});
  const update = toUpdate({ ...values, gstRate });
  expect(update.gst_rate_bp).toBe(gst_rate_bp);
  expect(
    toValues({
      shop_name: "",
      shop_address: null,
      gst_registered: true,
      gst_reg_no: null,
      max_discount_percent: 0,
      gst_rate_bp,
    }).gstRate,
  ).toBe(gstRate);
});

test.each(["", "9%", "-1", "100.01", "8.505", "9.", "1e1"])("refuses a GST rate of %j", (gstRate) =>
  expect(Object.keys(validate({ ...values, gstRate }))).toEqual(["gstRate"]),
);

test.each(["", "-1", "101", "10.5"])("refuses a maximum discount of %j", (maxDiscount) =>
  expect(Object.keys(validate({ ...values, maxDiscount }))).toEqual(["maxDiscount"]),
);

test("checks the length limits after trimming, counting an emoji as one character", () => {
  const atLimit = {
    ...values,
    shopName: ` ${"a".repeat(99)}🍜 `,
    shopAddress: "a".repeat(200),
    gstRegNo: "1".repeat(20),
  };
  expect(validate(atLimit)).toEqual({});
  expect(
    Object.keys(
      validate({
        ...values,
        shopName: "a".repeat(101),
        shopAddress: "a".repeat(201),
        gstRegNo: "1".repeat(21),
      }),
    ),
  ).toEqual(["shopName", "shopAddress", "gstRegNo"]);
});

test("a GST-registered shop needs an address and a GST number", () => {
  const missing = { ...values, shopAddress: " ", gstRegNo: "" };
  expect(Object.keys(validate(missing))).toEqual(["shopAddress", "gstRegNo"]);
  expect(validate({ ...missing, gstRegistered: false })).toEqual({});
});

test("a shop that is not GST-registered leaves its saved GST number and rate alone", () => {
  expect(toUpdate({ ...values, gstRegistered: false, shopAddress: "", gstRate: "?" })).toEqual({
    shop_name: "Tiong Lane Cafe",
    shop_address: null,
    gst_registered: false,
    max_discount_percent: 20,
  });
});
