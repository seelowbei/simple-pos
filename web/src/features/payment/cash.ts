import { formatCents, parseCents } from "../../lib/money.ts";

export const MAX_RECEIVED_CENTS = 1_000_000;

const NOTES = [500, 1000, 5000, 10_000];

export function quickAmounts(total: number): number[] {
  const sums = NOTES.map((note) => Math.ceil(total / note) * note);
  return [...new Set(sums)].filter((sum) => sum > total).slice(0, 3);
}

export const toText = (cents: number) => formatCents(cents).slice(1);

export const keypadKeys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "delete"];

export function pressKeypad(text: string, pressed: string): string {
  const cents = parseCents(text) ?? 0;
  return fromDigits(
    pressed === "delete" ? `${Math.floor(cents / 10)}` : `${cents}${pressed}`,
    text,
  );
}

export const retype = (value: string, before: string) =>
  fromDigits(value.replace(/\D/g, ""), before);

function fromDigits(digits: string, before: string): string {
  const cents = Number(digits);
  if (cents > MAX_RECEIVED_CENTS) return before;
  return cents === 0 ? "" : toText(cents);
}

export function cashError(text: string): string | undefined {
  if (text.trim() === "") return undefined;
  const cents = parseCents(text);
  if (cents === null) return "Enter an amount, such as 20 or 20.50.";
  if (cents > MAX_RECEIVED_CENTS) return `Enter at most ${formatCents(MAX_RECEIVED_CENTS)}.`;
  return undefined;
}
