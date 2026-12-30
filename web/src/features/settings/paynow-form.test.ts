import { expect, test } from "vitest";
import { toDetails, toValues, validate, type PayNowValues } from "./paynow-form.ts";

const uen: PayNowValues = {
  type: "uen",
  number: "00000000X",
  displayName: "TIONG LANE CAFE",
  isOwnNumber: true,
};
const mobile: PayNowValues = { ...uen, type: "mobile", number: "00000000" };

test.each([
  ["00000000X", "00000000X"],
  [" 0000 00000x ", "000000000X"],
  ["00000000X000Z", "00000000X000Z"],
])("accepts the UEN %j", (number, value) => {
  expect(validate({ ...uen, number })).toEqual({});
  expect(toDetails({ ...uen, number })).toEqual({
    type: "uen",
    value,
    display_name: "TIONG LANE CAFE",
    is_own_number: true,
  });
});

test.each(["00000000", "0000 0000", "+65 0000 0000", "6500000000", "0000-0000"])(
  "sends the mobile number %j with +65",
  (number) => {
    expect(validate({ ...mobile, number })).toEqual({});
    expect(toDetails({ ...mobile, number })).toMatchObject({
      type: "mobile",
      value: "+6500000000",
    });
  },
);

test.each([
  ["uen", ""],
  ["uen", "00000000"],
  ["uen", "00000000X00000"],
  ["uen", "00000000/X"],
  ["mobile", ""],
  ["mobile", "0000000"],
  ["mobile", "000000000"],
  ["mobile", "+60 0000 0000"],
  ["mobile", "0000000X"],
] as const)("refuses the %s %j", (type, number) =>
  expect(Object.keys(validate({ ...uen, type, number }))).toEqual(["number"]),
);

test("the display name is needed, and at most 25 characters after trimming", () => {
  expect(validate({ ...uen, displayName: ` ${"A".repeat(25)} ` })).toEqual({});
  expect(Object.keys(validate({ ...uen, displayName: "A".repeat(26) }))).toEqual(["displayName"]);
  expect(Object.keys(validate({ ...uen, displayName: "  " }))).toEqual(["displayName"]);
  expect(toDetails({ ...uen, displayName: " KOPI " }).display_name).toBe("KOPI");
});

test.each(["Kopi & Co. #01-23", "Ah Lim's", " !\"#$%&'()*+,-./ ", ":;<=>?@[\\]^_`{|}~"])(
  "accepts the display name %j",
  (displayName) => expect(validate({ ...uen, displayName })).toEqual({}),
);

test.each(["Café Kopi", "Ah Lim’s", "KOPI 🍜", "咖啡店", "KOPI\tCO", "KOPI\u00a0CO", "KOPI\u007f"])(
  "says which characters the display name %j can have",
  (displayName) =>
    expect(validate({ ...uen, displayName })).toEqual({
      displayName: expect.stringContaining("plain English letters, numbers and symbols"),
    }),
);

test("saved details must be confirmed again on every save", () => {
  const saved = {
    type: "uen",
    value: "00000000X",
    display_name: "KOPI",
    preview_qr_data: "Mock QR: do not pay",
  } as const;
  expect(Object.keys(validate(toValues(saved)))).toEqual(["isOwnNumber"]);
});
