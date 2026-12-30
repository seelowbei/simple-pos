import base64
import hashlib
import secrets
import time
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from app.clients.google import Google, GoogleError
from app.clients.mailjet import Mailjet
from app.config import Settings
from app.db import memberships, owners, sessions, users
from app.db.database import Database
from app.domain.google_login import default_shop_name, failed_check
from app.domain.team import normal_email
from app.domain.times import utc_text
from app.services import shops
from app.services.sessions import NewSession, new_session

SESSION_LIFETIME = timedelta(days=14)


@dataclass(frozen=True)
class LoginAttempt:
    """The values the browser keeps in a cookie while the user is at Google."""

    state: str = field(repr=False)
    nonce: str = field(repr=False)
    code_verifier: str = field(repr=False)

    def to_cookie(self) -> str:
        return f"{self.state}.{self.nonce}.{self.code_verifier}"

    @classmethod
    def from_cookie(cls, value: str) -> LoginAttempt | None:
        parts = value.split(".")
        return cls(*parts) if len(parts) == 3 and all(parts) else None


def start_login(google: Google) -> tuple[str, LoginAttempt]:
    """Return Google's address for this login, and the values to keep in the browser."""
    attempt = LoginAttempt(*(secrets.token_urlsafe(32) for _ in range(3)))
    digest = hashlib.sha256(attempt.code_verifier.encode()).digest()
    url = google.login_url(
        state=attempt.state,
        nonce=attempt.nonce,
        code_challenge=base64.urlsafe_b64encode(digest).rstrip(b"=").decode(),
    )
    return url, attempt


async def finish_login(
    db: Database,
    settings: Settings,
    google: Google,
    mailjet: Mailjet,
    attempt: LoginAttempt | None,
    state: str | None,
    code: str | None,
) -> NewSession:
    if not attempt or not state:
        raise GoogleError("the state is missing")
    if not secrets.compare_digest(state.encode(), attempt.state.encode()):
        raise GoogleError("the state does not match")
    if not code:
        raise GoogleError("Google sent no code")

    claims = await google.exchange_code(code, attempt.code_verifier)
    failed = failed_check(claims, client_id=google.client_id, nonce=attempt.nonce, now=time.time())
    if failed:
        raise GoogleError(f"the ID token failed the {failed} check")

    session = new_session(SESSION_LIFETIME)
    google_sub, email = claims["sub"], claims["email"]
    user_id = str(uuid4())
    signed_in_at = utc_text(datetime.now(UTC))
    [_, _, created, *_] = await db.batch(
        [
            users.save_google_user(
                user_id=user_id, google_sub=google_sub, email=email, signed_in_at=signed_in_at
            ),
            owners.update_google_owner(
                google_sub=google_sub, email=email, signed_in_at=signed_in_at
            ),
            # An existing user keeps their old ID, so this only finds a new one.
            owners.create_for_user(
                owner_id=str(uuid4()),
                user_id=user_id,
                shop_name=default_shop_name(email),
                created_at=signed_in_at,
                unless_invited=normal_email(email),
            ),
            memberships.add_missing_owner(google_sub),
            sessions.insert_for_google(
                id_hash=session.id_hash, google_sub=google_sub, expires_at=session.expires_at
            ),
        ]
    )
    if created.rows:
        await shops.send_welcome(settings, mailjet, email)
    return session
