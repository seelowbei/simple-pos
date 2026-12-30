import sqlite3

from fake_d1 import MIGRATIONS


def test_free_items_keeps_the_items_that_old_orders_point_to() -> None:
    connection = sqlite3.connect(":memory:", isolation_level=None)
    connection.execute("PRAGMA foreign_keys = ON")
    files = sorted(MIGRATIONS.glob("*.sql"))
    free_items = next(file for file in files if file.name == "0004_free_items.sql")
    for file in files[: files.index(free_items)]:
        connection.executescript(file.read_text())
    connection.executescript("""
        INSERT INTO owners (id, google_sub, shop_name, created_at) VALUES ('o', 'g', 'Shop', '');
        INSERT INTO items (id, owner_id, name, sku, price_cents, image_id, active)
          VALUES ('a', 'o', 'Kopi', 'A', 150, 'image', 1), ('b', 'o', 'Teh', NULL, 160, NULL, 0);
        INSERT INTO orders (id, owner_id, order_no, idempotency_key, request_hash, subtotal_cents,
          total_cents, shop_name, gst_registered, created_at)
          VALUES ('order', 'o', 1, 'key', 'hash', 150, 150, 'Shop', 0, '');
        INSERT INTO order_lines (id, order_id, line_no, item_id, name, unit_price_cents, qty,
          net_cents) VALUES ('line', 'order', 1, 'a', 'Kopi', 150, 1, 150);
    """)
    before = connection.execute("SELECT * FROM items").fetchall()

    connection.executescript(f"BEGIN; {free_items.read_text()} COMMIT;")

    assert connection.execute("SELECT * FROM items").fetchall() == before
    assert connection.execute("PRAGMA foreign_key_check").fetchall() == []
    connection.execute("UPDATE items SET price_cents = 0 WHERE id = 'b'")
    connection.close()
