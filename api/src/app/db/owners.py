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
