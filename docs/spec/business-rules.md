# Business rules

All rounding is half up, to the nearest cent, using integers:

```python
def div_round(n: int, d: int) -> int:
    return (2 * n + d) // (2 * d)
```

## Items

A shop can have at most 100 items on sale. Hidden items do not count, so hiding one makes room, and showing one again needs room. A shop already over the limit keeps its items.

It can have at most 500 items in total, including hidden ones. Items are never deleted, so a shop at that limit edits a hidden item instead of adding one.

An item can cost $0.00. The page asks the owner to confirm when an item is added at $0.00 or its price changes to $0.00; the API does not.

## Cart pricing

The browser sends item IDs, quantities, a discount percentage and a promo code, never prices. The quote and the order use the same function:

1. `subtotal` = sum of `unit_price × qty`
2. `discount` = `div_round(subtotal × percent, 100)`
3. `remaining` = `subtotal − discount`
4. `promo` = `div_round(remaining × value, 100)` for a percentage, or `min(value, remaining)` for a fixed amount
5. `total` = `remaining − promo`

Limits: 1 to 50 different items, quantity 1 to 999, discount from 0% to the shop's maximum, and a total of at most $500.00. Repeated item IDs are merged.

Promo codes are stored in upper case and matched without regard to case. A code must be active, within its dates, under its limit, and the subtotal must meet its minimum spend. The use is claimed when the cashier presses Pay, returned once if the unpaid order is cancelled, and not returned after a refund.

## GST

Catalog prices include GST. For a GST-registered shop:

```text
gst = div_round(total × rate_bp, 10000 + rate_bp)
```

A $40.00 total at 9% contains $3.30. If the shop is not registered, GST is 0 and is not shown anywhere. Settings changes affect new orders only; the details are fixed when Pay is pressed.

## Invoices

Every paid order gets one invoice, including $0 orders. Demo shop invoices, on the page and in the PDF, carry the mark "Demo: not a valid tax document"; other shops' invoices do not.

| Shop | Title | Contents |
| --- | --- | --- |
| Not GST-registered | Invoice | Shop name, address if set, invoice number, date, payment method, items with quantity and unit price, each discount, total |
| GST-registered | Tax invoice | All of the above, plus address, GST number, GST amount and "Price payable includes GST" |

After a refund, the original amounts stay the same. Each refund's date, amount and GST appear below the total.

The page fits a phone screen for short invoices. The PDF is built in the browser. The email holds the invoice details and the link; the address is not stored. Each invoice can be emailed at most 3 times, and demo shop invoices cannot be emailed.

## Refunds

Refunds are cash only, need a reason, and cannot be edited or deleted. Unpaid orders and $0 orders cannot be refunded.

**Line share:** when the order is created, `total` is split across lines in proportion to `unit_price × qty`. Round each share down, then give the leftover cents to the largest remainders, with ties going to the lower line number. The result is `net_cents`. If every item is $0.00, every share is 0.

**Refund amount per line:** work from the running quantity, so partial refunds always add up:

```text
amount = div_round(net × (refunded_qty + qty), line_qty) − div_round(net × refunded_qty, line_qty)
```

**Refund GST:** apply the GST formula to the order's running refunded total, then subtract the GST already refunded.

Example: two of A at $15.00 and one B at $20.00, less 10% and $5.00, comes to $40.00. A's share is $24.00 and B's is $16.00.

| Refund | Amount | GST |
| --- | --- | --- |
| One A | $12.00 | $0.99 |
| One B | $16.00 | $1.32 |
| One A | $12.00 | $0.99 |
| All | $40.00 | $3.30 |

The confirm request includes the amount shown to the cashier. If it no longer matches, the API returns `REFUND_CHANGED` and the page asks for a new quote.

## Sales report

The date range uses Singapore days, up to 366. Sales count on `paid_at`, refunds on their own `created_at`.

| Figure | Definition |
| --- | --- |
| Gross sales | Subtotals of paid orders |
| Discounts | Cart discounts plus promo discounts |
| Refunds | Refunds given in the range |
| Net sales | Gross sales − discounts − refunds |
| By day | Net sales for each day |
| By item | Quantity and `net_cents` sold, less quantity and amount refunded |
| By payment method | Order totals, with Stripe and cashier-confirmed PayNow separate |
| By promo code | Paid orders using the code, and discount given |
| GST | GST on sales − GST on refunds |
| Cash | Cash order totals − all refunds |

Each item is one row with its current name, left out if its quantity and net sales are both zero, as after a full refund. $0 orders have their own payment method row. The page leaves the GST section out when the range has no GST.

The report shows sales, not bank receipts, because Stripe deducts its fees separately.
