# Data model

Money is whole cents. Percentages for discounts are whole numbers. GST rates are basis points, so 9% is `900`. Times are UTC text in `YYYY-MM-DDTHH:MM:SSZ` format. IDs are random UUIDs.

## Schema

```sql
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
  legal_accepted_at TEXT,
  CHECK (is_demo = 1 OR google_sub IS NOT NULL),
  CHECK (gst_registered = 0 OR (gst_reg_no IS NOT NULL AND shop_address IS NOT NULL))
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  legal_accepted_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE memberships (
  shop_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'cashier')),
  joined_at TEXT NOT NULL,
  PRIMARY KEY (shop_id, user_id)
);
CREATE UNIQUE INDEX one_owner_per_shop ON memberships(shop_id) WHERE role = 'owner';
CREATE UNIQUE INDEX one_owned_shop ON memberships(user_id) WHERE role = 'owner';
CREATE INDEX memberships_user ON memberships(user_id);

CREATE TABLE invitations (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  email TEXT NOT NULL CHECK (email = lower(email)),
  created_at TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  UNIQUE (shop_id, email)
);
CREATE INDEX invitations_email ON invitations(email);

CREATE TABLE member_sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  shop_id TEXT REFERENCES owners(id) ON DELETE SET NULL,
  demo_role TEXT CHECK (demo_role IN ('owner', 'cashier')),
  expires_at TEXT NOT NULL,
  CHECK ((user_id IS NULL) = (demo_role IS NOT NULL))
);
CREATE INDEX member_sessions_user ON member_sessions(user_id);
CREATE INDEX member_sessions_shop ON member_sessions(shop_id);

-- Only the code from before memberships reads this.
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
  price_cents INTEGER NOT NULL CHECK (price_cents BETWEEN 0 AND 100000),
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
  sold_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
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
CREATE INDEX orders_promo ON orders(promo_code_id) WHERE promo_code_id IS NOT NULL;
CREATE INDEX orders_sold_by ON orders(sold_by_user_id) WHERE sold_by_user_id IS NOT NULL;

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
CREATE INDEX order_lines_item ON order_lines(item_id);

CREATE TABLE payment_attempts (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  stripe_account_id TEXT NOT NULL,
  payment_intent_id TEXT UNIQUE,
  amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('creating', 'open', 'failed', 'cancelled', 'succeeded')),
  created_at TEXT NOT NULL,
  access_lost INTEGER NOT NULL DEFAULT 0 CHECK (access_lost IN (0, 1))
);
CREATE UNIQUE INDEX one_live_attempt ON payment_attempts(order_id)
  WHERE status IN ('creating', 'open', 'failed');
CREATE INDEX payment_attempts_order ON payment_attempts(order_id);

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
CREATE INDEX refund_lines_refund ON refund_lines(refund_id);
CREATE INDEX refund_lines_order_line ON refund_lines(order_line_id);

CREATE TABLE usage_counters (
  key TEXT NOT NULL,
  day TEXT NOT NULL,
  count INTEGER NOT NULL,
  max_count INTEGER NOT NULL,
  PRIMARY KEY (key, day),
  CHECK (count <= max_count)
);
```

`owners` is the shop table, and `owner_id` in other tables means the shop. A person is in `users`, and `memberships` links people to shops. A shop has one owner, and a person owns at most one shop. `invitations` holds the open and recently expired [invitations](security.md#invitations), with the address in lower case.

A session is in `member_sessions`. A demo session has no user, and its role comes from `demo_role`.

### Shops from before memberships

The migration that added memberships only made empty tables and one column. Nothing is copied:

- **Accounts:** every Google login saves the user, then adds an owner membership for the shop in `owners` with the same `google_sub`, if there is one without a membership. This also covers a shop created by the old code during a deploy or after a rollback.
- **Sessions:** the new code reads only `member_sessions`, so everyone signs in again once.
- **Rollback:** the old code reads only `sessions`, so it never sees a cashier's session. If cashier sessions were kept there, the old code would treat every cashier as the owner. A cashier who signs in during a rollback gets their own empty shop.
- New shops still fill in `google_sub`, `email` and `legal_accepted_at` in `owners`, because the old code and a `CHECK` need them.
- `sessions` can be dropped in a later release, once a rollback past this change is no longer needed. Until then, deleting an account or signing out everywhere also deletes the rows of the person's own shop there, so a rollback cannot bring those sessions back.

### Orders and invoices

Order rows hold the shop and GST details used at the time of sale. Invoices read them from the order, so they are not copied twice. Display numbers are formatted as `ORD-000123` and `INV-000123`.

`sold_by_user_id` is the person who pressed Pay, even if someone else took the payment. It is empty for older orders, the demo shop, and people who deleted their account.

## Item images

Image files are in Workers KV, not D1. `items.image_id` is empty when the item has no image.

| Shop | `image_id` | File |
| --- | --- | --- |
| Demo | A seeded file name, such as `kopi-o` | Static file `/demo-items/kopi-o.svg` |
| Every other shop | A new random UUID for each upload | KV key `<owner_id>/<image_id>` |

**Replace an image**
1. Check that the item belongs to the owner.
2. Write the new file to KV under a new ID.
3. Update `items.image_id`, scoped to the owner.
4. Delete the old file.

KV and D1 cannot share a transaction, so this order matters: a failure can leave an unused file, but never an item pointing to a missing one. Unused files are logged, not cleaned up.

IDs are never reused. KV can take 60 seconds or more to show a change everywhere, so overwriting a file could show the old image.

**Remove an image:** clear `items.image_id`, then delete the file. Making an item inactive keeps its image. Orders and invoices do not store images.

## Atomic writes

D1 has no interactive transactions. `batch()` runs its statements in one transaction and rolls back if any statement fails. An update that matches no rows is **not** a failure, so each write below relies on a constraint or repeats its condition in every statement.

A broken constraint reaches the service as a `ConstraintError`, with its kind and the columns or expression that failed.

D1 receives Python integers as `REAL`, because they pass through JavaScript numbers. `INTEGER` columns turn them back, but an expression does not: `? / 2` gives a fraction. Work out amounts in `domain/`, or use `CAST(? AS INTEGER)`. The SQLite test setup does the same.

**Sign in with Google**
1. Insert the user, or update the email and agreement time of an existing one.
2. Update the same in the shop with that `google_sub`, if there is one.
3. Insert the shop, only if step 1 made a new user and their address has no open invitation.
4. Insert the owner membership if it is missing, selected from `owners`.
5. Insert the session. Its shop is the person's own, or else the one they joined first.

**Create your own shop**
1. Insert the shop by selecting the user, only if they own none.
2. Insert the owner membership, selected from the new shop.
3. Set the session's shop, only if that membership exists.

**Invite**
1. Insert the invitation, only if members and invitations together are below 20. No rows means `LIMIT_REACHED`. A second invitation for the address breaks the unique key.
2. Count the email towards the owner's daily limit, only if step 1 saved the invitation. The `CHECK` rolls back both at the limit.
3. After the batch, send the email.

**Send an invitation again:** renew the invitation, then count the email only if the invitation exists, in one batch.

**Email an invoice**
1. Count the email towards the owner's daily limit, only if the invoice has emails left. The `CHECK` fails the batch at the limit.
2. Add 1 to `email_count`, only if it is below 3. No rows means `LIMIT_REACHED`.
3. After the batch, send the email.

**Accept an invitation**
1. Insert the cashier membership by selecting the invitation, only if its email is the user's and it has not expired. An existing member keeps their role.
2. Set the session's shop, only if that membership exists.
3. Delete the invitation, only if that membership exists.

Every step finds the shop through the open invitation. If step 3 matches nothing, the answer is `NOT_FOUND`. An invitation cancelled at the same moment therefore either adds the member or does nothing.

**Remove a cashier, or leave:** delete the membership, only if its role is `cashier`.

**Add or show an item:** the insert, or the update that makes a hidden item active, counts the shop's active items in its own `WHERE`. It matches no rows when there are already 100, so two requests at once cannot pass the limit. In the demo shop, a new item is then counted towards the daily limit, only if it was saved.

**Create order**
1. `UPDATE promo_codes SET used_count = used_count + 1 WHERE id = ? AND owner_id = ? AND active = 1`. The `CHECK` fails if the limit is reached.
2. Increase `owners.next_order_no`.
3. Insert the order with `order_no = next_order_no - 1`. Set `promo_code_id` with a subquery that only finds an active code; a missing code breaks the promo `CHECK`. Set `sold_by_user_id` to the signed-in person.
4. Insert the lines.
5. In the demo shop, count the order towards the daily limit. This is last, so a repeated request fails on its idempotency key and not on the limit.

**Mark paid**, shared by every payment method. The first three writes repeat the same guard: the order is `pending`, and no attempt is live except the one being paid.
1. Insert the invoice by selecting from the guarded order and `owners.next_invoice_no`.
2. Increase `owners.next_invoice_no` if the guard holds.
3. Set the order to `paid`.
4. For Stripe, save the PaymentIntent ID and set the attempt to `succeeded` if the order is no longer `pending`. This also records a payment that arrives after the order was cancelled or paid another way.
5. Read back the order and invoice.

For Stripe, the guard ignores the attempt being paid by its ID. A repeat matches nothing and returns the existing invoice.

**Cancel**
1. Decrease the promo code's `used_count` if the order is `pending` with no live attempt.
2. Set the order to `cancelled` under the same guard.

After [lost access](payments.md#lost-access), the same batch first sets the attempt to `cancelled` with `access_lost = 1`.

**Reset the demo shop**
1. Create the shop if it is missing.
2. Delete its data, children first, but only attempts that are not live. An order with a live attempt then breaks a foreign key, which rolls everything back. Each delete also requires `is_demo = 1`.
3. Insert the seed data with the same statements as real sales, so its numbers follow the shop's counters.

**Delete an account**
1. If the person owns a shop, delete its data with the same statements as the demo reset, but each requires `is_demo = 0`. A live Stripe attempt rolls everything back and returns `PAYMENTS_PENDING`.
2. Delete the shop, then the user. Foreign keys remove the memberships, invitations and sessions, and clear `sold_by_user_id` on orders in other shops. Other members of the shop keep their accounts.
3. After the batch, delete the item images from KV, using the image IDs the batch returned. A file that cannot be deleted is logged, and the account stays deleted.

**Refund**
1. Insert the refund with `refund_no` = the number of refunds just read, plus 1. Two simultaneous refunds clash on the unique key, and the loser gets `REFUND_CHANGED`.
2. Insert refund lines and increase each line's `refunded_qty`.
3. Increase `refunded_cents` and `refunded_gst_cents` on the order.

**Usage counters** are upserted in a batch. They hold the daily limits for demo sign-ins, new orders, items and promo codes in the demo shop, image uploads and invitation emails. The `CHECK` rejects the write when a limit is reached. A day starts at midnight in Singapore.
