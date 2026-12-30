import { formatCents } from "../../lib/money.ts";
import type { Promo } from "./promos-api.ts";

export const discountText = ({ type, value }: Promo) =>
  `${type === "percent" ? `${value}%` : formatCents(value)} off`;

export const usesText = ({ max_uses, used_count }: Promo) =>
  formatCount(used_count) + (max_uses === null ? "" : ` of ${formatCount(max_uses)}`);

export const minSpendText = ({ min_spend_cents }: Promo) =>
  min_spend_cents > 0 ? `spend ${formatCents(min_spend_cents)} or more` : null;

export const formatCount = (count: number) => count.toLocaleString("en-SG");

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** Promo dates are Singapore days. Reading them as a `Date` could move them by a day. */
function readDay(iso: string) {
  const [year, month, day] = iso.split("-").map(Number) as [number, number, number];
  return { year: ` ${year}`, month: ` ${MONTHS[month - 1]}`, day };
}

export function datesText({ starts_on, ends_on }: Promo): string | null {
  const first = starts_on ? readDay(starts_on) : null;
  const last = ends_on ? readDay(ends_on) : null;
  if (first && last) {
    const end = `${last.day}${last.month}${last.year}`;
    if (starts_on === ends_on) return end;
    if (first.year !== last.year) return `${first.day}${first.month}${first.year} to ${end}`;
    if (first.month !== last.month) return `${first.day}${first.month} to ${end}`;
    return `${first.day} to ${end}`;
  }
  if (first) return `from ${first.day}${first.month}${first.year}`;
  if (last) return `until ${last.day}${last.month}${last.year}`;
  return null;
}

export const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
