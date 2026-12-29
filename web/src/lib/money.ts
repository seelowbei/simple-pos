export function formatCents(cents: number): string {
  if (!Number.isSafeInteger(cents)) {
    throw new RangeError(`Money must be whole cents, got ${cents}`);
  }
  const size = Math.abs(cents);
  const rest = size % 100;
  const dollars = ((size - rest) / 100).toLocaleString("en-SG");
  return `${cents < 0 ? "−" : ""}$${dollars}.${String(rest).padStart(2, "0")}`;
}
