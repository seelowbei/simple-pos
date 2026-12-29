CREATE TABLE owners (
  id TEXT PRIMARY KEY,
  google_sub TEXT UNIQUE,
  email TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
  shop_name TEXT NOT NULL,
  shop_address TEXT,
  gst_registered INTEGER NOT NULL DEFAULT 0 CHECK (gst_registered IN (0, 1)),
  gst_reg_no TEXT,
  gst_rate_bp INTEGER NOT NULL DEFAULT 900 CHECK (gst_rate_bp BETWEEN 0 AND 10000),
  max_discount_percent INTEGER NOT NULL DEFAULT 20 CHECK (max_discount_percent BETWEEN 0 AND 100),
  stripe_account_id TEXT UNIQUE,
  stripe_linked INTEGER NOT NULL DEFAULT 0 CHECK (stripe_linked IN (0, 1)),
  stripe_status TEXT NOT NULL DEFAULT 'not_connected'
    CHECK (stripe_status IN ('not_connected', 'incomplete', 'under_review', 'ready')),
  paynow_type TEXT CHECK (paynow_type IN ('mobile', 'uen')),
  paynow_value TEXT,
  paynow_name TEXT,
  next_order_no INTEGER NOT NULL DEFAULT 1,
  next_invoice_no INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  CHECK (is_demo = 1 OR google_sub IS NOT NULL),
  CHECK (gst_registered = 0 OR (gst_reg_no IS NOT NULL AND shop_address IS NOT NULL))
);

CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES owners(id),
  expires_at TEXT NOT NULL
);

CREATE TABLE items (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES owners(id),
  name TEXT NOT NULL,
  sku TEXT,
  price_cents INTEGER NOT NULL CHECK (price_cents BETWEEN 1 AND 100000),
  image_id TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);
CREATE INDEX items_owner ON items(owner_id, active);

CREATE TABLE promo_codes (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES owners(id),
  code TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('percent', 'fixed')),
  value INTEGER NOT NULL CHECK (value > 0 AND (type = 'fixed' OR value <= 100)),
  max_uses INTEGER CHECK (max_uses > 0),
  used_count INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  starts_at TEXT,
  ends_at TEXT,
  min_spend_cents INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  UNIQUE (owner_id, code),
  CHECK (max_uses IS NULL OR used_count <= max_uses)
);

CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES owners(id),
  order_no INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'cancelled')),
  payment_method TEXT CHECK (payment_method IN ('cash', 'paynow_stripe', 'paynow_manual', 'none')),
  subtotal_cents INTEGER NOT NULL,
  discount_percent INTEGER NOT NULL DEFAULT 0,
  discount_cents INTEGER NOT NULL DEFAULT 0,
  promo_code_id TEXT REFERENCES promo_codes(id),
  promo_code TEXT,
  promo_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL CHECK (total_cents BETWEEN 0 AND 50000),
  shop_name TEXT NOT NULL,
  shop_address TEXT,
  gst_registered INTEGER NOT NULL,
  gst_reg_no TEXT,
  gst_rate_bp INTEGER,
  gst_cents INTEGER NOT NULL DEFAULT 0,
  refunded_cents INTEGER NOT NULL DEFAULT 0,
  refunded_gst_cents INTEGER NOT NULL DEFAULT 0,
  cash_received_cents INTEGER,
  change_cents INTEGER,
  system_qr_shown_at TEXT,
  created_at TEXT NOT NULL,
  paid_at TEXT,
  UNIQUE (owner_id, order_no),
  UNIQUE (owner_id, idempotency_key),
  CHECK (total_cents = subtotal_cents - discount_cents - promo_cents),
  CHECK ((promo_code IS NULL) = (promo_code_id IS NULL)),
  CHECK (refunded_cents BETWEEN 0 AND total_cents),
  CHECK (refunded_gst_cents BETWEEN 0 AND gst_cents)
);
CREATE INDEX orders_owner_created ON orders(owner_id, created_at);
CREATE INDEX orders_owner_paid ON orders(owner_id, paid_at);
CREATE INDEX orders_pending ON orders(created_at) WHERE status = 'pending';

CREATE TABLE order_lines (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  line_no INTEGER NOT NULL,
  item_id TEXT NOT NULL REFERENCES items(id),
  name TEXT NOT NULL,
  unit_price_cents INTEGER NOT NULL,
  qty INTEGER NOT NULL CHECK (qty BETWEEN 1 AND 999),
  net_cents INTEGER NOT NULL CHECK (net_cents >= 0),
  refunded_qty INTEGER NOT NULL DEFAULT 0,
  UNIQUE (order_id, line_no),
  CHECK (refunded_qty BETWEEN 0 AND qty)
);

CREATE TABLE payment_attempts (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  stripe_account_id TEXT NOT NULL,
  payment_intent_id TEXT UNIQUE,
  amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('creating', 'open', 'failed', 'cancelled', 'succeeded')),
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX one_live_attempt ON payment_attempts(order_id)
  WHERE status IN ('creating', 'open', 'failed');

CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES owners(id),
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
  invoice_no INTEGER NOT NULL,
  token TEXT NOT NULL UNIQUE,
  email_count INTEGER NOT NULL DEFAULT 0 CHECK (email_count <= 3),
  issued_at TEXT NOT NULL,
  UNIQUE (owner_id, invoice_no)
);

CREATE TABLE refunds (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES owners(id),
  order_id TEXT NOT NULL REFERENCES orders(id),
  refund_no INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  gst_cents INTEGER NOT NULL CHECK (gst_cents >= 0),
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (order_id, refund_no),
  UNIQUE (owner_id, idempotency_key)
);
CREATE INDEX refunds_owner_created ON refunds(owner_id, created_at);

CREATE TABLE refund_lines (
  id TEXT PRIMARY KEY,
  refund_id TEXT NOT NULL REFERENCES refunds(id),
  order_line_id TEXT NOT NULL REFERENCES order_lines(id),
  qty INTEGER NOT NULL CHECK (qty > 0),
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0)
);

CREATE TABLE usage_counters (
  key TEXT NOT NULL,
  day TEXT NOT NULL,
  count INTEGER NOT NULL,
  max_count INTEGER NOT NULL,
  PRIMARY KEY (key, day),
  CHECK (count <= max_count)
);
