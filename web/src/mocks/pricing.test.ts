import { expect, test } from "vitest";
import { orders } from "./handlers/orders.ts";
import { priceCart, splitTotal } from "./pricing.ts";

const example = orders[0]!;
const cart = {
  lines: example.lines.map(({ item_id, qty }) => ({ item_id, qty })),
  discount_percent: 10,
  promo_code: "welcome2",
};

test("the mock quote gives the totals of the example order", () => {
  expect(priceCart(cart)).toMatchObject({ totals: example.totals, problems: [] });
});

test("the mock order splits its total like the example order", () => {
  const shares = splitTotal(
    example.totals.total_cents,
    example.lines.map((line) => line.amount_cents),
  );
  expect(shares).toEqual(example.lines.map((line) => line.net_cents));
});

test("the mock quote lists every problem and hides the totals", () => {
  const { lines, totals, problems } = priceCart({
    lines: [...cart.lines, { item_id: "item-barley-water", qty: 1 }],
    discount_percent: 50,
    promo_code: "KOPI10",
  });
  expect(lines).toHaveLength(4);
  expect(totals).toBeNull();
  expect(problems.map(({ code }) => code)).toEqual([
    "ITEM_UNAVAILABLE",
    "DISCOUNT_TOO_HIGH",
    "PROMO_USED_UP",
  ]);
});
