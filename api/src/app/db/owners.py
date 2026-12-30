from dataclasses import fields

from app.db.database import ConstraintError, Database, Param, Row, Statement
from app.domain.paynow_qr import PayNowDetails
from app.domain.shop_settings import ShopSettings
from app.domain.stripe import StripeLink, StripeStatus

SETTINGS_COLUMNS = tuple(field.name for field in fields(ShopSettings))


def update_google_owner(*, google_sub: str, email: str, signed_in_at: str) -> Statement:
    return Statement(
        "UPDATE owners SET email = ?, legal_accepted_at = ? WHERE google_sub = ?",
        (email, signed_in_at, google_sub),
    )


def create_for_user(
    *,
    owner_id: str,
    user_id: str,
    shop_name: str,
    created_at: str,
    unless_invited: str | None = None,
) -> Statement:
    """Create the user's own shop and return its ID.

    Matches no rows if the user does not exist or has a shop, or if the address in
    `unless_invited` has an open invitation.
    """
    invited = ""
    params: tuple[Param, ...] = (owner_id, shop_name, created_at, user_id)
    if unless_invited is not None:
        invited = "AND NOT EXISTS (SELECT 1 FROM invitations WHERE email = ? AND expires_at > ?)"
        params += (unless_invited, created_at)
    return Statement(
        f"""
        INSERT INTO owners (id, google_sub, email, shop_name, created_at, legal_accepted_at)
        SELECT ?, u.google_sub, u.email, ?, ?, u.legal_accepted_at
        FROM users u
        WHERE u.id = ?
          AND NOT EXISTS (SELECT 1 FROM memberships WHERE user_id = u.id AND role = 'owner')
          {invited}
        ON CONFLICT (google_sub) DO NOTHING
        RETURNING id
        """,
        params,
    )


def create_demo_owner(
    *,
    owner_id: str,
    shop_name: str,
    shop_address: str | None,
    gst_reg_no: str | None,
    created_at: str,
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


async def exists(db: Database, owner_id: str) -> bool:
    return (
        await db.fetch_one(Statement("SELECT 1 FROM owners WHERE id = ?", (owner_id,))) is not None
    )


async def get_google_sub(db: Database, owner_id: str) -> str:
    """Every shop except the demo one has a Google account."""
    row = await db.fetch_one(Statement("SELECT google_sub FROM owners WHERE id = ?", (owner_id,)))
    if row is None or row["google_sub"] is None:
        raise LookupError("The shop has no Google account.")
    google_sub: str = row["google_sub"]
    return google_sub


def select_settings(owner_id: str) -> Statement:
    return Statement(f"SELECT {', '.join(SETTINGS_COLUMNS)} FROM owners WHERE id = ?", (owner_id,))


async def get_settings(db: Database, owner_id: str) -> ShopSettings:
    row = await db.fetch_one(select_settings(owner_id))
    if row is None:
        raise LookupError("The owner does not exist.")
    return to_settings(row)


def update_settings(owner_id: str, changes: dict[str, Param]) -> Statement:
    """Change only the given columns, and return the saved settings."""
    columns = [column for column in SETTINGS_COLUMNS if column in changes]
    values = [changes[column] for column in columns]
    return Statement(
        f"""
        UPDATE owners SET {", ".join(f"{column} = ?" for column in columns)} WHERE id = ?
        RETURNING {", ".join(SETTINGS_COLUMNS)}
        """,
        (*(int(value) if isinstance(value, bool) else value for value in values), owner_id),
    )


def to_settings(row: Row) -> ShopSettings:
    flags: Row = {"gst_registered": bool(row["gst_registered"])}
    return ShopSettings(**row | flags)


def is_gst_incomplete(error: ConstraintError) -> bool:
    return error.kind == "CHECK" and "gst_registered = 0 OR" in error.detail


async def get_paynow(db: Database, owner_id: str) -> PayNowDetails | None:
    row = await db.fetch_one(
        Statement(
            """
            SELECT paynow_type AS type, paynow_value AS value, paynow_name AS name
            FROM owners WHERE id = ? AND paynow_type IS NOT NULL
            """,
            (owner_id,),
        )
    )
    return PayNowDetails(**row) if row else None


def save_paynow(owner_id: str, details: PayNowDetails) -> Statement:
    return Statement(
        "UPDATE owners SET paynow_type = ?, paynow_value = ?, paynow_name = ? WHERE id = ?",
        (details.type, details.value, details.name, owner_id),
    )


async def get_stripe_link(db: Database, owner_id: str) -> StripeLink:
    row = await db.fetch_one(
        Statement(
            "SELECT stripe_account_id, stripe_linked, stripe_status FROM owners WHERE id = ?",
            (owner_id,),
        )
    )
    if row is None:
        raise LookupError("The owner does not exist.")
    return StripeLink(row["stripe_account_id"], bool(row["stripe_linked"]), row["stripe_status"])


def link_demo_stripe(*, owner_id: str, account_id: str) -> Statement:
    """Link the demo shop's own account. Its status is read from Stripe later."""
    return Statement(
        """
        UPDATE owners
        SET stripe_account_id = ?, stripe_linked = 1, stripe_status = 'incomplete'
        WHERE id = ? AND is_demo = 1 AND stripe_account_id IS NOT ?
        """,
        (account_id, owner_id, account_id),
    )


def save_stripe_status(account_id: str, status: StripeStatus) -> Statement:
    """Save a linked account's status. An unlinked account stays unlinked."""
    return Statement(
        "UPDATE owners SET stripe_status = ? WHERE stripe_account_id = ? AND stripe_linked = 1",
        (status, account_id),
    )


def forget_stripe(account_id: str) -> Statement:
    """Unlink an account that no longer gives this app access, and clear its ID."""
    return Statement(
        """
        UPDATE owners
        SET stripe_account_id = NULL, stripe_linked = 0, stripe_status = 'not_connected'
        WHERE stripe_account_id = ?
        """,
        (account_id,),
    )


async def is_stripe_linked(db: Database, account_id: str) -> bool:
    found = Statement(
        "SELECT 1 FROM owners WHERE stripe_account_id = ? AND stripe_linked = 1", (account_id,)
    )
    return await db.fetch_one(found) is not None
