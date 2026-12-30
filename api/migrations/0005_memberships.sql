-- The old code reads only `sessions`, so after a rollback it never takes a cashier for the owner.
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

ALTER TABLE orders ADD COLUMN sold_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX orders_sold_by ON orders(sold_by_user_id) WHERE sold_by_user_id IS NOT NULL;
