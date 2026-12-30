import type { Schemas } from "../lib/api.ts";
import { divRound } from "./pricing.ts";

type Order = Schemas["OrderOut"];

export function quoteRefund(
  order: Order,
  wanted: Schemas["RefundLineIn"][],
): Schemas["RefundQuoteOut"] | null {
  const lines: Schemas["RefundLineOut"][] = [];
  for (const { line_id, qty } of wanted) {
    const line = order.lines.find(({ id }) => id === line_id);
    if (!line || line.refunded_qty + qty > line.qty) return null;
    const upTo = (count: number) => divRound(line.net_cents * count, line.qty);
    const amount_cents = upTo(line.refunded_qty + qty) - upTo(line.refunded_qty);
    lines.push({ line_id, name: line.name, qty, amount_cents });
  }
  const amount_cents = lines.reduce((sum, line) => sum + line.amount_cents, 0);
  const rate = order.totals.gst_rate_bp;
  const gst = (cents: number) => (rate ? divRound(cents * rate, 10_000 + rate) : 0);
  const gst_cents = gst(order.refunded_cents + amount_cents) - order.refunded_gst_cents;
  return { lines, amount_cents, gst_cents };
}

export function withRefund(order: Order, refund: Schemas["RefundOut"]): Order {
  const refundedQty = (id: string) => refund.lines.find((l) => l.line_id === id)?.qty ?? 0;
  return {
    ...order,
    lines: order.lines.map((l) => ({ ...l, refunded_qty: l.refunded_qty + refundedQty(l.id) })),
    refunded_cents: order.refunded_cents + refund.amount_cents,
    refunded_gst_cents: order.refunded_gst_cents + refund.gst_cents,
    refunds: [...order.refunds, refund],
  };
}
