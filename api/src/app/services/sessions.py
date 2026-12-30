import hashlib
import secrets
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

from app.db import sessions
from app.db.database import Database
from app.domain.owner import Owner
from app.domain.times import utc_text


@dataclass(frozen=True)
class NewSession:
    """`id` goes in the cookie. Only `id_hash` is stored."""

    id: str = field(repr=False)
    id_hash: str = field(repr=False)
    lifetime: timedelta
    expires_at: str


def hash_session_id(session_id: str) -> str:
    return hashlib.sha256(session_id.encode()).hexdigest()


def new_session(lifetime: timedelta) -> NewSession:
    session_id = secrets.token_urlsafe(32)
    return NewSession(
        id=session_id,
        id_hash=hash_session_id(session_id),
        lifetime=lifetime,
        expires_at=utc_text(datetime.now(UTC) + lifetime),
    )


async def find_owner(db: Database, session_id: str) -> Owner | None:
    return await sessions.find_owner(
        db, id_hash=hash_session_id(session_id), now=utc_text(datetime.now(UTC))
    )


async def end_session(db: Database, owner_id: str, session_id: str) -> None:
    await db.batch([sessions.delete(id_hash=hash_session_id(session_id), owner_id=owner_id)])


async def delete_expired(db: Database) -> None:
    await db.batch([sessions.delete_expired(utc_text(datetime.now(UTC)))])
