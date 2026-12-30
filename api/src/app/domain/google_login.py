from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

ISSUERS = ("https://accounts.google.com", "accounts.google.com")
MAX_SHOP_NAME = 100


@dataclass(frozen=True, slots=True)
class GoogleAccount:
    sub: str
    email: str


def failed_check(
    claims: Mapping[str, Any], *, client_id: str, nonce: str, now: float
) -> str | None:
    """Name the first ID token check that fails, without its value."""
    expires = claims.get("exp")
    checks = {
        "issuer": claims.get("iss") in ISSUERS,
        "audience": claims.get("aud") == client_id,
        "expiry": isinstance(expires, int | float) and expires > now,
        "nonce": bool(nonce) and claims.get("nonce") == nonce,
        "subject": bool(claims.get("sub")) and isinstance(claims.get("sub"), str),
        "email": bool(claims.get("email")) and isinstance(claims.get("email"), str),
        "email_verified": claims.get("email_verified") in (True, "true"),
    }
    return next((name for name, passed in checks.items() if not passed), None)


def default_shop_name(email: str) -> str:
    return email[:MAX_SHOP_NAME]
