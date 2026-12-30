export function formatCents(cents: number): string {
  if (!Number.isSafeInteger(cents)) {
    throw new RangeError(`Money must be whole cents, got ${cents}`);
  }
  const size = Math.abs(cents);
  const rest = size % 100;
  const dollars = ((size - rest) / 100).toLocaleString("en-SG");
  return `${cents < 0 ? "−" : ""}$${dollars}.${String(rest).padStart(2, "0")}`;
}

/** Reads a typed amount, such as "5.50" or "$1,000", as whole cents. Returns null if it is not one. */
export function parseCents(text: string): number | null {
  const match = /^\$?\s*(\d+|\d{1,3}(?:,\d{3})+)?(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const [, dollars, rest] = match;
  if (dollars === undefined && rest === undefined) return null;
  const cents = Number(`${(dollars ?? "").replaceAll(",", "")}${(rest ?? "").padEnd(2, "0")}`);
  return Number.isSafeInteger(cents) ? cents : null;
}
