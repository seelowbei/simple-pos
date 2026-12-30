import { ApiError } from "../../lib/api.ts";
import { formatCents, parseCents } from "../../lib/money.ts";
import type { Item, ItemFields } from "./items-api.ts";

export type ItemDraft = { name: string; sku: string; price: string };
export type ItemErrors = Partial<Record<keyof ItemDraft, string>>;

const MAX_NAME = 100;
const MAX_SKU = 50;
const MAX_PRICE_CENTS = 100_000;
export const MAX_ACTIVE_ITEMS = 100;

export const draftOf = (item: Item | null): ItemDraft => ({
  name: item?.name ?? "",
  sku: item?.sku ?? "",
  price: item ? formatCents(item.price_cents) : "",
});

/** The API counts characters, not UTF-16 units. */
const length = (text: string) => [...text].length;

type Read = { fields: ItemFields; errors?: never } | { fields?: never; errors: ItemErrors };

export function readDraft(draft: ItemDraft): Read {
  const name = draft.name.trim();
  const sku = draft.sku.trim();
  const price_cents = parseCents(draft.price);
  const errors: ItemErrors = {};

  if (!name) errors.name = "Enter a name.";
  else if (length(name) > MAX_NAME) errors.name = `Use ${MAX_NAME} characters or fewer.`;

  if (length(sku) > MAX_SKU) errors.sku = `Use ${MAX_SKU} characters or fewer.`;

  if (price_cents === null) errors.price = "Enter a price, such as 5.50.";
  else if (price_cents < 0 || price_cents > MAX_PRICE_CENTS) {
    errors.price = `Enter a price from ${formatCents(0)} to ${formatCents(MAX_PRICE_CENTS)}.`;
  }

  if (price_cents === null || Object.keys(errors).length > 0) return { errors };
  return { fields: { name, sku: sku || null, price_cents } };
}

export function adviceFor(error: unknown, isDemo = false): string {
  switch (error instanceof ApiError ? error.code : "UNKNOWN") {
    case "NETWORK":
      return "Check your connection and try again.";
    case "NOT_FOUND":
      return "This item is no longer in the shop.";
    case "VALIDATION":
      return "Check the details and try again.";
    case "DEMO_LOCKED":
      return "Photos can’t be changed in the demo shop.";
    case "IMAGE_INVALID":
      return "Choose another photo.";
    case "LIMIT_REACHED":
      return isDemo
        ? `The demo shop has ${MAX_ACTIVE_ITEMS} items on sale, or has reached today’s limit of new items. Hide one, or try again tomorrow.`
        : `The shop already has ${MAX_ACTIVE_ITEMS} items on sale. Hide one to make room.`;
    default:
      return "Something went wrong on our side. Try again.";
  }
}

export function photoAdviceFor(error: unknown): string {
  return error instanceof ApiError && error.code === "LIMIT_REACHED"
    ? "The shop has reached its limit of 50 photos a day. Try again tomorrow."
    : adviceFor(error);
}
