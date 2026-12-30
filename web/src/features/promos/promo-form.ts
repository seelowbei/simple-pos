import { ApiError } from "../../lib/api.ts";
import { formatCents, parseCents } from "../../lib/money.ts";
import { formatCount } from "./promo-text.ts";
import type { NewPromo, Promo, PromoTerms } from "./promos-api.ts";

export type TermsDraft = { firstDay: string; lastDay: string; maxUses: string; minSpend: string };
export type PromoDraft = TermsDraft & { code: string; type: Promo["type"]; value: string };
export type PromoErrors = Partial<Record<keyof PromoDraft, string>>;

const MAX = 1_000_000;

export const draftOf = (promo: Promo | null): PromoDraft => ({
  code: "",
  type: "percent",
  value: "",
  firstDay: promo?.starts_on ?? "",
  lastDay: promo?.ends_on ?? "",
  maxUses: promo?.max_uses?.toString() ?? "",
  minSpend: promo ? formatCents(promo.min_spend_cents) : "",
});

type Read<Fields> = { fields: Fields; errors?: never } | { fields?: never; errors: PromoErrors };

export function readTerms(draft: TermsDraft, usedCount: number): Read<PromoTerms> {
  const { firstDay, lastDay } = draft;
  const max_uses = draft.maxUses.trim() ? parseWhole(draft.maxUses) : null;
  const min_spend_cents = draft.minSpend.trim() ? parseCents(draft.minSpend) : 0;
  const errors: PromoErrors = {};

  if (firstDay && lastDay && lastDay < firstDay) {
    errors.lastDay = "Choose the first day or a later one.";
  }

  if (draft.maxUses.trim()) {
    if (max_uses === null || max_uses < 1 || max_uses > MAX) {
      errors.maxUses = `Enter a whole number from 1 to ${formatCount(MAX)}.`;
    } else if (max_uses < usedCount) {
      const uses = formatCount(usedCount);
      errors.maxUses = `Enter ${uses} or more. Uses so far: ${uses}.`;
    }
  }

  if (min_spend_cents === null) errors.minSpend = "Enter an amount, such as 10.00.";
  else if (min_spend_cents > MAX) errors.minSpend = `Enter ${formatCents(MAX)} or less.`;

  if (min_spend_cents === null || Object.keys(errors).length > 0) return { errors };
  return {
    fields: { max_uses, starts_on: firstDay || null, ends_on: lastDay || null, min_spend_cents },
  };
}

export function readNewPromo(draft: PromoDraft, takenCodes: string[]): Read<NewPromo> {
  const code = draft.code.trim().toUpperCase();
  const { type } = draft;
  const value = type === "percent" ? parseWhole(draft.value) : parseCents(draft.value);
  const terms = readTerms(draft, 0);
  const errors: PromoErrors = { ...terms.errors };

  if (code && !/^[A-Z0-9]{3,20}$/.test(code)) errors.code = "Use 3 to 20 letters and digits.";
  else if (takenCodes.includes(code)) errors.code = "You already have this code. Use another one.";

  if (type === "percent") {
    if (value === null || value < 1 || value > 100) {
      errors.value = "Enter a whole number from 1 to 100.";
    }
  } else if (value === null) errors.value = "Enter an amount, such as 2.00.";
  else if (value < 1 || value > MAX) {
    errors.value = `Enter an amount from ${formatCents(1)} to ${formatCents(MAX)}.`;
  }

  if (value === null || !terms.fields || Object.keys(errors).length > 0) return { errors };
  return { fields: { code: code || null, type, value, ...terms.fields } };
}

const parseWhole = (text: string) => (/^\d{1,9}$/.test(text.trim()) ? Number(text) : null);

export function adviceFor(error: unknown, invalid = "Check the details and try again."): string {
  switch (error instanceof ApiError ? error.code : "UNKNOWN") {
    case "NETWORK":
      return "Check your connection and try again.";
    case "NOT_FOUND":
      return "This code is no longer in the shop.";
    case "VALIDATION":
      return invalid;
    case "LIMIT_REACHED":
      return "The demo shop has reached today’s limit of new codes. Try again tomorrow.";
    default:
      return "Something went wrong on our side. Try again.";
  }
}
