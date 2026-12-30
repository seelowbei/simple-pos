import type { Schemas } from "../../lib/api.ts";

export type SettingsValues = {
  shopName: string;
  shopAddress: string;
  gstRegistered: boolean;
  gstRegNo: string;
  gstRate: string;
  maxDiscount: string;
};

export type SettingsErrors = Partial<Record<keyof SettingsValues, string>>;

export function toValues(settings: Schemas["SettingsOut"]): SettingsValues {
  return {
    shopName: settings.shop_name,
    shopAddress: settings.shop_address ?? "",
    gstRegistered: settings.gst_registered,
    gstRegNo: settings.gst_reg_no ?? "",
    gstRate: formatRate(settings.gst_rate_bp),
    maxDiscount: String(settings.max_discount_percent),
  };
}

/** The GST number and rate are checked only while their fields are shown. */
export function validate(values: SettingsValues): SettingsErrors {
  const errors: SettingsErrors = {};

  if (!values.shopName.trim()) errors.shopName = "Enter a shop name.";
  else if (length(values.shopName) > 100) errors.shopName = "Use 100 characters or fewer.";

  if (values.gstRegistered && !values.shopAddress.trim()) {
    errors.shopAddress = "Enter an address. GST-registered shops need one.";
  } else if (length(values.shopAddress) > 200) {
    errors.shopAddress = "Use 200 characters or fewer.";
  }

  if (values.gstRegistered) {
    if (!values.gstRegNo.trim()) errors.gstRegNo = "Enter your GST registration number.";
    else if (length(values.gstRegNo) > 20) errors.gstRegNo = "Use 20 characters or fewer.";
    if (parseRate(values.gstRate) === null) {
      errors.gstRate = "Enter a rate from 0 to 100, such as 9 or 8.5.";
    }
  }

  if (parsePercent(values.maxDiscount) === null) {
    errors.maxDiscount = "Enter a whole number from 0 to 100.";
  }
  return errors;
}

/** Expects values that passed `validate`. */
export function toUpdate(values: SettingsValues): Schemas["SettingsUpdate"] {
  const update: Schemas["SettingsUpdate"] = {
    shop_name: values.shopName.trim(),
    shop_address: values.shopAddress.trim() || null,
    gst_registered: values.gstRegistered,
    max_discount_percent: parsePercent(values.maxDiscount) ?? undefined,
  };
  if (!values.gstRegistered) return update;
  return {
    ...update,
    gst_reg_no: values.gstRegNo.trim(),
    gst_rate_bp: parseRate(values.gstRate) ?? undefined,
  };
}

/** Counts characters as the API does, so an emoji is one. */
const length = (text: string) => [...text.trim()].length;

function formatRate(basisPoints: number): string {
  const rest = basisPoints % 100;
  const whole = String((basisPoints - rest) / 100);
  return rest ? `${whole}.${String(rest).padStart(2, "0").replace(/0$/, "")}` : whole;
}

function parseRate(text: string): number | null {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const basisPoints = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return basisPoints <= 10_000 ? basisPoints : null;
}

function parsePercent(text: string): number | null {
  if (!/^\d{1,3}$/.test(text.trim())) return null;
  const percent = Number(text);
  return percent <= 100 ? percent : null;
}
