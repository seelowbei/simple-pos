from app.db.database import Statement


def save_google_user(*, user_id: str, google_sub: str, email: str, signed_in_at: str) -> Statement:
    """Create the user, or only update the email and agreement time of an existing one."""
    return Statement(
        """
        INSERT INTO users (id, google_sub, email, legal_accepted_at, created_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (google_sub) DO UPDATE
        SET email = excluded.email, legal_accepted_at = excluded.legal_accepted_at
        """,
        (user_id, google_sub, email, signed_in_at, signed_in_at),
    )


def delete(user_id: str) -> Statement:
    """Delete the user. Foreign keys remove their memberships and sessions."""
    return Statement("DELETE FROM users WHERE id = ?", (user_id,))
