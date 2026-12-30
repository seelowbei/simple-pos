-- 1 when an attempt was closed without an answer, because Stripe refuses this app the account.
ALTER TABLE payment_attempts ADD COLUMN access_lost INTEGER NOT NULL DEFAULT 0
  CHECK (access_lost IN (0, 1));

-- Deleting a row looks for rows that point to it. Without these, the demo reset scans whole tables.
CREATE INDEX payment_attempts_order ON payment_attempts(order_id);
CREATE INDEX order_lines_item ON order_lines(item_id);
CREATE INDEX orders_promo ON orders(promo_code_id) WHERE promo_code_id IS NOT NULL;
CREATE INDEX refund_lines_refund ON refund_lines(refund_id);
CREATE INDEX refund_lines_order_line ON refund_lines(order_line_id);
