import type { Schemas } from "../lib/api.ts";
import { formatCents } from "../lib/money.ts";
import { items } from "./handlers/items.ts";
import { promos } from "./handlers/promos.ts";
import { settings } from "./handlers/settings.ts";

const MAX_TOTAL_CENTS = 50_000;

const divRound = (n: number, d: number) => Math.floor((2 * n + d) / (2 * d));

/** Stands in for `price_cart` in the API, and follows docs/spec/business-rules.md. */
export function priceCart(cart: Schemas["CartIn"]): Schemas["QuoteOut"] {
  const problems: Schemas["CartProblem"][] = [];
  const lines: Schemas["SaleLine"][] = [];
  for (const { item_id, qty } of cart.lines) {
    const item = items.find(({ id, active }) => id === item_id && active);
    if (item) {
      const { name, price_cents } = item;
      const amount_cents = price_cents * qty;
      lines.push({ item_id, name, unit_price_cents: price_cents, qty, amount_cents });
    } else {
      const message = "This item is no longer on sale.";
      problems.push({ code: "ITEM_UNAVAILABLE", message, item_id });
    }
  }

  const { discount_percent } = cart;
  const { max_discount_percent, gst_registered, gst_rate_bp } = settings;
  if (discount_percent > max_discount_percent) {
    const message = `The discount can be at most ${max_discount_percent}%.`;
    problems.push({ code: "DISCOUNT_TOO_HIGH", message, item_id: null });
  }

  const subtotal_cents = lines.reduce((sum, line) => sum + line.amount_cents, 0);
  const discount_cents = divRound(subtotal_cents * discount_percent, 100);
  const remaining = subtotal_cents - discount_cents;
  const promo_code = cart.promo_code?.trim().toUpperCase() || null;
  let promo_cents = 0;
  if (promo_code) {
    const promo = promos.find(({ code }) => code === promo_code);
    const problem = promoProblem(promo, subtotal_cents);
    if (problem) problems.push({ ...problem, item_id: null });
    else if (promo?.type === "percent") promo_cents = divRound(remaining * promo.value, 100);
    else if (promo) promo_cents = Math.min(promo.value, remaining);
  }

  const total_cents = remaining - promo_cents;
  if (problems.length === 0 && total_cents > MAX_TOTAL_CENTS) {
    const message = `The total can be at most ${formatCents(MAX_TOTAL_CENTS)}.`;
    problems.push({ code: "ORDER_TOO_LARGE", message, item_id: null });
  }
  if (problems.length > 0) return { lines, totals: null, problems };

  const rate = gst_registered ? gst_rate_bp : null;
  return {
    lines,
    totals: {
      subtotal_cents,
      discount_percent,
      discount_cents,
      promo_code,
      promo_cents,
      total_cents,
      gst_rate_bp: rate,
      gst_cents: rate ? divRound(total_cents * rate, 10_000 + rate) : 0,
    },
    problems,
  };
}

function promoProblem(promo: Schemas["PromoOut"] | undefined, subtotal: number) {
  if (promo?.status === "used_up") {
    return { code: "PROMO_USED_UP", message: "This code has reached its limit." } as const;
  }
  const message =
    promo === undefined
      ? "This code is not valid."
      : promo.status === "ended"
        ? "This code has ended."
        : promo.status !== "active"
          ? "This code is not active."
          : subtotal < promo.min_spend_cents
            ? `This code needs a subtotal of at least ${formatCents(promo.min_spend_cents)}.`
            : null;
  return message && ({ code: "PROMO_INVALID", message } as const);
}

/** Each line's share of the total. Leftover cents go to the largest remainders. */
export function splitTotal(total: number, amounts: number[]): number[] {
  const subtotal = amounts.reduce((sum, amount) => sum + amount, 0);
  const shares = amounts.map((amount) => Math.floor((total * amount) / subtotal));
  const leftover = total - shares.reduce((sum, share) => sum + share, 0);
  const byRemainder = amounts
    .map((amount, index) => ({ index, remainder: (total * amount) % subtotal }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const { index } of byRemainder.slice(0, leftover)) shares[index]! += 1;
  return shares;
}
