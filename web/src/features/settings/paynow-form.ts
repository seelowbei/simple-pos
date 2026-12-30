import type { Schemas } from "../../lib/api.ts";

export type PayNowType = Schemas["PayNowDetailsIn"]["type"];

export type PayNowValues = {
  type: PayNowType;
  number: string;
  displayName: string;
  isOwnNumber: boolean;
};

export type PayNowErrors = Partial<Record<keyof PayNowValues, string>>;

export function toValues(saved: Schemas["PayNowDetailsOut"] | null): PayNowValues {
  return {
    type: saved?.type ?? "uen",
    number: saved?.value ?? "",
    displayName: saved?.display_name ?? "",
    isOwnNumber: false,
  };
}

export function validate(values: PayNowValues): PayNowErrors {
  const errors: PayNowErrors = {};
  if (parseNumber(values) === null) {
    errors.number =
      values.type === "uen"
        ? "Enter a UEN of 9 to 13 letters and digits."
        : "Enter an 8-digit Singapore mobile number.";
  }
  const name = values.displayName.trim();
  if (!name) errors.displayName = "Enter a display name.";
  else if ([...name].length > 25) errors.displayName = "Use 25 characters or fewer.";
  else if (!/^[ -~]+$/.test(name)) {
    errors.displayName =
      "Use plain English letters, numbers and symbols. No accents, emoji or curly quotes.";
  }
  if (!values.isOwnNumber) {
    errors.isOwnNumber = "Tick this to confirm. Payments go to this mobile number or UEN.";
  }
  return errors;
}

export function toDetails(values: PayNowValues): Schemas["PayNowDetailsIn"] {
  return {
    type: values.type,
    value: parseNumber(values) ?? values.number.trim(),
    display_name: values.displayName.trim(),
    is_own_number: true,
  };
}

function parseNumber({ type, number }: PayNowValues): string | null {
  const text = number.replace(/[\s-]/g, "").toUpperCase();
  if (type === "uen") return /^[A-Z\d]{9,13}$/.test(text) ? text : null;
  const digits = /^(?:\+?65)?(\d{8})$/.exec(text)?.[1];
  return digits ? `+65${digits}` : null;
}
