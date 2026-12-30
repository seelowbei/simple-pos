from app.db.database import Statement


def save_google_owner(
    *, owner_id: str, google_sub: str, email: str, shop_name: str, created_at: str
) -> Statement:
    """Create the owner, or only update the email of an existing one."""
    return Statement(
        """
        INSERT INTO owners (id, google_sub, email, shop_name, created_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email
        """,
        (owner_id, google_sub, email, shop_name, created_at),
    )


def create_demo_owner(
    *, owner_id: str, shop_name: str, shop_address: str, gst_reg_no: str, created_at: str
) -> Statement:
    """Create the demo shop, or leave an existing one unchanged."""
    return Statement(
        """
        INSERT INTO owners
          (id, is_demo, shop_name, shop_address, gst_registered, gst_reg_no, created_at)
        VALUES (?, 1, ?, ?, 1, ?, ?)
        ON CONFLICT (id) DO NOTHING
        """,
        (owner_id, shop_name, shop_address, gst_reg_no, created_at),
    )
