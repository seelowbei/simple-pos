import { expect, test } from "vitest";
import type { Schemas } from "../lib/api.ts";
import { orders } from "./handlers/orders.ts";
import { quoteRefund, withRefund } from "./refunds.ts";

const line = (id: string, qty: number, unit_price_cents: number, net_cents: number) => ({
  ...orders[0]!.lines[0]!,
  id,
  qty,
  unit_price_cents,
  amount_cents: qty * unit_price_cents,
  net_cents,
});
const example: Schemas["OrderOut"] = {
  ...orders[1]!,
  lines: [line("a", 2, 1500, 2400), line("b", 1, 2000, 1600)],
  totals: { ...orders[1]!.totals, total_cents: 4000, gst_cents: 330 },
};

test("mock refunds follow the example in the business rules", () => {
  let order = example;
  const amounts = ["a", "b", "a"].map((line_id) => {
    const quote = quoteRefund(order, [{ line_id, qty: 1 }])!;
    const { id, refund_no, reason, created_at } = orders[2]!.refunds[0]!;
    order = withRefund(order, { id, refund_no, reason, created_at, ...quote });
    return [quote.amount_cents, quote.gst_cents];
  });
  expect(amounts).toEqual([
    [1200, 99],
    [1600, 132],
    [1200, 99],
  ]);
  expect(order.refunded_cents).toBe(4000);
  expect(quoteRefund(order, [{ line_id: "a", qty: 1 }])).toBeNull();
});
