import base64
import json
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode

from app.clients import http
from app.config import Settings

LOGIN_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"


class GoogleError(Exception):
    """A Google login step failed. The message is logged, so it never holds a code or token."""


@dataclass(frozen=True)
class Google:
    settings: Settings

    @property
    def client_id(self) -> str:
        if not self.settings.google_client_id:
            raise GoogleError("GOOGLE_CLIENT_ID is missing")
        return self.settings.google_client_id.get_secret_value()

    @property
    def client_secret(self) -> str:
        if not self.settings.google_client_secret:
            raise GoogleError("GOOGLE_CLIENT_SECRET is missing")
        return self.settings.google_client_secret.get_secret_value()

    @property
    def redirect_uri(self) -> str:
        return f"{self.settings.app_origin}/api/auth/google/callback"

    def login_url(self, *, state: str, nonce: str, code_challenge: str) -> str:
        query = {
            "response_type": "code",
            "scope": "openid email",
            "client_id": self.client_id,
            "redirect_uri": self.redirect_uri,
            "state": state,
            "nonce": nonce,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
        }
        return f"{LOGIN_URL}?{urlencode(query)}"

    async def exchange_code(self, code: str, code_verifier: str) -> dict[str, Any]:
        """Return the ID token's claims, which the caller must still check."""
        form = {
            "grant_type": "authorization_code",
            "code": code,
            "client_id": self.client_id,
            "client_secret": self.client_secret,
            "redirect_uri": self.redirect_uri,
            "code_verifier": code_verifier,
        }
        try:
            response = await http.send("POST", TOKEN_URL, data=form)
        except http.ConnectionFailed:
            raise GoogleError("the token request did not complete") from None
        if response.status_code != 200:
            raise GoogleError(f"the token request returned {response.status_code}")
        try:
            return read_claims(response.json()["id_token"])
        except AttributeError, IndexError, KeyError, TypeError, ValueError:
            raise GoogleError("the token response could not be read") from None


def read_claims(id_token: str) -> dict[str, Any]:
    payload = id_token.split(".")[1]
    claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
    if not isinstance(claims, dict):
        raise ValueError("The claims are not an object")
    return claims
