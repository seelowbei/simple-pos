from datetime import timedelta

from fastapi import Request, Response

from app.config import Settings
from app.services.google_login import LoginAttempt
from app.services.sessions import NewSession

SESSION = "session"
GOOGLE_LOGIN = "google_login"
GOOGLE_LOGIN_LIFETIME = timedelta(minutes=10)


def cookie_name(settings: Settings, name: str) -> str:
    return name if settings.environment == "local" else f"__Host-{name}"


def read_cookie(request: Request, settings: Settings, name: str) -> str | None:
    return request.cookies.get(cookie_name(settings, name))


def clear_cookie(response: Response, settings: Settings, name: str) -> None:
    response.delete_cookie(
        cookie_name(settings, name),
        path="/",
        secure=settings.environment != "local",
        httponly=True,
        samesite="lax",
    )


def set_session_cookie(response: Response, settings: Settings, session: NewSession) -> None:
    _set_cookie(response, settings, SESSION, session.id, session.lifetime)


def set_google_login_cookie(response: Response, settings: Settings, attempt: LoginAttempt) -> None:
    _set_cookie(response, settings, GOOGLE_LOGIN, attempt.to_cookie(), GOOGLE_LOGIN_LIFETIME)


def _set_cookie(
    response: Response, settings: Settings, name: str, value: str, lifetime: timedelta
) -> None:
    response.set_cookie(
        cookie_name(settings, name),
        value,
        max_age=int(lifetime.total_seconds()),
        path="/",
        secure=settings.environment != "local",
        httponly=True,
        samesite="lax",
    )
