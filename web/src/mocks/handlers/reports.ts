import type { Schemas } from "../../lib/api.ts";
import { http } from "../http.ts";
import { splitTotal } from "../pricing.ts";
import { items } from "./items.ts";

const DAY_MS = 86_400_000;
const PROMO_CENTS = 200;

const sum = (amounts: number[]) => amounts.reduce((total, amount) => total + amount, 0);
const gstIn = (cents: number) => Math.floor((2 * cents * 900 + 10_900) / (2 * 10_900));

function salesOn(day: number) {
  const past = day * DAY_MS <= Date.now();
  const closed = !past || day % 11 === 3;
  const qty = items.map((_, index) => (closed ? 0 : ((day * (index + 3)) % (13 - index)) + 2));
  const gross = sum(items.map((item, index) => item.price_cents * qty[index]!));
  const promos = closed ? 0 : day % 4;
  const refunded = !past ? 0 : closed ? 6 : day % 9 === 0 ? 1 : 0;
  return { day, qty, gross, promos, refunded, paid: gross - promos * PROMO_CENTS };
}

export function salesReport(from: string, to: string): Schemas["SalesReport"] {
  const first = Date.parse(from) / DAY_MS;
  const length = Date.parse(to) / DAY_MS - first + 1;
  const days = Array.from({ length }, (_, index) => salesOn(first + index));

  const refundedQty = sum(days.map((day) => day.refunded));
  const refundOf = (qty: number) => qty * items[0]!.price_cents;
  const refunds = refundOf(refundedQty);
  const gross = sum(days.map((day) => day.gross));
  const promos = sum(days.map((day) => day.promos));
  const paid = gross - promos * PROMO_CENTS;
  const [cash, stripe, manual] = splitTotal(paid, [5, 4, 2]) as [number, number, number];

  const soldQty = items.map((_, index) => sum(days.map((day) => day.qty[index]!)));
  const amounts = items.map((item, index) => item.price_cents * soldQty[index]!);
  const shares = gross > 0 ? splitTotal(paid, amounts) : amounts;

  return {
    gross_sales_cents: gross,
    discounts_cents: promos * PROMO_CENTS,
    refunds_cents: refunds,
    net_sales_cents: paid - refunds,
    by_day: days.map((day) => ({
      day: new Date(day.day * DAY_MS).toISOString().slice(0, 10),
      net_sales_cents: day.paid - refundOf(day.refunded),
    })),
    by_item: items
      .map(({ id, name }, index) => ({
        item_id: id,
        name,
        qty: soldQty[index]! - (index === 0 ? refundedQty : 0),
        net_sales_cents: shares[index]! - (index === 0 ? refunds : 0),
      }))
      .filter(({ qty, net_sales_cents }) => qty !== 0 || net_sales_cents !== 0)
      .sort((a, b) => b.net_sales_cents - a.net_sales_cents),
    by_payment_method:
      paid > 0
        ? [
            { method: "cash", total_cents: cash },
            { method: "paynow_stripe", total_cents: stripe },
            { method: "paynow_manual", total_cents: manual },
          ]
        : [],
    by_promo_code:
      promos > 0
        ? [{ code: "WELCOME2", order_count: promos, discount_cents: promos * PROMO_CENTS }]
        : [],
    gst: {
      sales_cents: gstIn(paid),
      refunds_cents: gstIn(refunds),
      net_cents: gstIn(paid) - gstIn(refunds),
    },
    cash: { sales_cents: cash, refunds_cents: refunds, net_cents: cash - refunds },
  };
}

export const reportHandlers = [
  http.get("/api/reports/sales", ({ query, response }) =>
    response(200).json(salesReport(query.get("from")!, query.get("to")!)),
  ),
];
