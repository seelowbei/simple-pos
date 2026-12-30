-- SQLite cannot change a CHECK, so the table is rebuilt to allow a price of 0.
-- Do not rename a new table into place: only inserting into `items` satisfies the foreign keys of
-- old order lines, so the commit would fail.
PRAGMA defer_foreign_keys = ON;

CREATE TABLE items_copy AS SELECT * FROM items;
DROP TABLE items;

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

INSERT INTO items (id, owner_id, name, sku, price_cents, image_id, active)
  SELECT id, owner_id, name, sku, price_cents, image_id, active FROM items_copy;
DROP TABLE items_copy;
