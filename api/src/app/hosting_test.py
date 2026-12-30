"""Temporary routes for task S8. docs/hosting-test.md says how to use and remove them."""

import base64
import hashlib
import hmac
import json
import secrets
import time
from typing import Annotated, Any
from urllib.parse import urlencode
from uuid import uuid4

from fastapi import APIRouter, Depends, Header, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from app.clients import http
from app.config import Settings
from app.db.database import ConstraintError, Statement
from app.dependencies import CurrentSettings, Db
from app.errors import AppError, ErrorCode
from app.hosting_test_page import PAGE

OAUTH_COOKIE = "hosting_test_oauth"
RESULT_SECONDS = 24 * 60 * 60
WEBHOOK_TOLERANCE_SECONDS = 300
MAX_IMAGE_BYTES = 100 * 1024

warm = False


def log_run(name: str) -> None:
    global warm
    print(f"hosting-test {name} {'warm' if warm else 'cold'}")
    warm = True


def is_on(settings: Settings) -> bool:
    return settings.environment != "production" and settings.hosting_test_key is not None


async def require_on(settings: CurrentSettings) -> None:
    if not is_on(settings):
        raise AppError(ErrorCode.NOT_FOUND, "Not found.")


async def require_key(
    settings: CurrentSettings, key: Annotated[str, Header(alias="X-Hosting-Test-Key")] = ""
) -> None:
    expected = settings.hosting_test_key
    if not expected or not hmac.compare_digest(key.encode(), expected.get_secret_value().encode()):
        raise AppError(ErrorCode.NOT_FOUND, "Not found.")


router = APIRouter(
    prefix="/hosting-test", include_in_schema=False, dependencies=[Depends(require_on)]
)
WITH_KEY = [Depends(require_key)]


def reject(message: str) -> AppError:
    return AppError(ErrorCode.VALIDATION, message)


@router.get("")
async def hosting_test_page() -> HTMLResponse:
    return HTMLResponse(PAGE, headers={"X-Robots-Tag": "noindex", "X-Frame-Options": "DENY"})


@router.post("/d1", dependencies=WITH_KEY)
async def hosting_test_d1(db: Db) -> dict[str, Any]:
    log_run("d1")
    owner_id = f"hosting-test-{uuid4()}"
    insert = (
        "INSERT INTO owners (id, is_demo, shop_name, gst_rate_bp, created_at)"
        " VALUES (?, 1, 'Hosting test', ?, '2026-01-01T00:00:00Z')"
    )
    failed = None
    try:
        await db.batch(
            [
                Statement(insert, (owner_id, 900)),
                Statement(insert, (f"{owner_id}-bad", -1)),
            ]
        )
    except ConstraintError as error:
        failed = error.kind
    rows = await db.fetch_all(Statement("SELECT id FROM owners WHERE id = ?", (owner_id,)))
    if rows:
        await db.batch([Statement("DELETE FROM owners WHERE id = ?", (owner_id,))])
    return {"passed": failed == "CHECK" and not rows, "failed": failed, "rows_left": len(rows)}


@router.post("/kv", dependencies=WITH_KEY)
async def hosting_test_kv(request: Request) -> dict[str, Any]:
    log_run("kv")
    sent = await request.body()
    if len(sent) > MAX_IMAGE_BYTES or not sent.startswith(b"\xff\xd8\xff"):
        raise reject("Send a JPEG of at most 100 KB.")
    images = request.scope["env"].IMAGES
    key = f"hosting-test/{uuid4()}"
    await images.put(key, sent, {"expirationTtl": RESULT_SECONDS})
    stored = bytes(await images.get(key, "arrayBuffer"))
    await images.delete(key)
    return {"passed": stored == sent, "bytes": len(stored)}


async def call_stripe(
    settings: Settings, method: str, path: str, *, data: dict | None = None, key: str | None = None
) -> dict[str, Any]:
    if not settings.stripe_secret_key or not settings.demo_stripe_account_id:
        raise reject("The Stripe settings are missing.")
    headers = {
        "Authorization": f"Bearer {settings.stripe_secret_key.get_secret_value()}",
        "Stripe-Account": settings.demo_stripe_account_id.get_secret_value(),
    }
    if key:
        headers["Idempotency-Key"] = key
    response = await http.send(
        method, f"https://api.stripe.com/v1/{path}", headers=headers, data=data
    )
    body = response.json()
    if response.status_code != 200:
        error = body.get("error", {})
        shown = ("code", "param") if response.status_code in (401, 403) else ("code", "message")
        detail = " ".join(str(error[name]) for name in shown if error.get(name))
        raise AppError(ErrorCode.STRIPE_ERROR, f"Stripe {response.status_code}: {detail}")
    return body


@router.post("/stripe", dependencies=WITH_KEY)
async def hosting_test_stripe(settings: CurrentSettings) -> dict[str, Any]:
    log_run("stripe")
    attempt = str(uuid4())
    intent = await call_stripe(
        settings,
        "POST",
        "payment_intents",
        key=attempt,
        data={
            "amount": "100",
            "currency": "sgd",
            "confirm": "true",
            "automatic_payment_methods[enabled]": "true",
            "automatic_payment_methods[allow_redirects]": "never",
            "payment_method_data[type]": "paynow",
            "metadata[hosting_test]": settings.environment,
        },
    )
    qr = (intent.get("next_action") or {}).get("paynow_display_qr_code") or {}
    return {
        "passed": intent["livemode"] is False and bool(qr.get("data")),
        "id": intent["id"],
        "status": intent["status"],
        "qr_fields": sorted(qr),
        "qr_image": qr.get("image_url_svg"),
    }


@router.get("/stripe/{intent_id}", dependencies=WITH_KEY)
async def hosting_test_stripe_status(
    intent_id: str, request: Request, settings: CurrentSettings
) -> dict[str, Any]:
    log_run("stripe-status")
    if not intent_id.startswith("pi_") or not intent_id.replace("_", "").isalnum():
        raise reject("This is not a PaymentIntent ID.")
    intent = await call_stripe(settings, "GET", f"payment_intents/{intent_id}")
    webhook = await request.scope["env"].IMAGES.get(f"hosting-test/webhook/{intent_id}")
    return {
        "passed": intent["status"] == "succeeded" and webhook == "payment_intent.succeeded",
        "status": intent["status"],
        "webhook": webhook,
    }


@router.post("/email", dependencies=WITH_KEY)
async def hosting_test_email(settings: CurrentSettings) -> dict[str, Any]:
    log_run("email")
    if settings.environment != "staging" or not settings.email_allowlist:
        raise reject("Only staging sends email, to an allowed address.")
    if not settings.mailjet_api_key or not settings.mailjet_secret_key:
        raise reject("The Mailjet settings are missing.")
    message = {
        "From": {"Email": "invoices@cellow.space", "Name": "Simple POS"},
        "To": [{"Email": min(settings.email_allowlist)}],
        "Subject": "[Staging] Hosting test",
        "TextPart": "The Simple POS hosting test sent this email.",
    }
    response = await http.send(
        "POST",
        "https://api.mailjet.com/v3.1/send",
        auth=(
            settings.mailjet_api_key.get_secret_value(),
            settings.mailjet_secret_key.get_secret_value(),
        ),
        json={"Messages": [message]},
    )
    results = response.json().get("Messages") or [{}]
    status = results[0].get("Status")
    return {
        "passed": response.status_code == 200 and status == "success",
        "http_status": response.status_code,
        "status": status,
    }


@router.get("/cron", dependencies=WITH_KEY)
async def hosting_test_cron(request: Request) -> dict[str, Any]:
    ran_at = await request.scope["env"].IMAGES.get("hosting-test/cron")
    return {"passed": ran_at is not None, "last_run": ran_at}


async def run_cron(env: Any) -> None:
    if not is_on(Settings.from_env(env)):
        return
    log_run("cron")
    ran_at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    await env.IMAGES.put("hosting-test/cron", ran_at, {"expirationTtl": RESULT_SECONDS})


def callback_url(settings: Settings) -> str:
    return f"{settings.app_origin}/api/auth/google/callback"


def cookie_name(settings: Settings) -> str:
    return OAUTH_COOKIE if settings.environment == "local" else f"__Host-{OAUTH_COOKIE}"


def base64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


@router.get("/google")
async def hosting_test_google(settings: CurrentSettings) -> RedirectResponse:
    log_run("google-login")
    if not settings.google_client_id:
        raise reject("The Google settings are missing.")
    state, nonce, verifier = (secrets.token_urlsafe(32) for _ in range(3))
    query = urlencode(
        {
            "response_type": "code",
            "scope": "openid email",
            "client_id": settings.google_client_id.get_secret_value(),
            "redirect_uri": callback_url(settings),
            "state": state,
            "nonce": nonce,
            "code_challenge": base64url(hashlib.sha256(verifier.encode()).digest()),
            "code_challenge_method": "S256",
        }
    )
    response = RedirectResponse(f"https://accounts.google.com/o/oauth2/v2/auth?{query}", 302)
    response.set_cookie(
        cookie_name(settings),
        f"{state}.{nonce}.{verifier}",
        max_age=600,
        path="/",
        secure=settings.environment != "local",
        httponly=True,
        samesite="lax",
    )
    return response


def id_token_checks(token: str, client_id: str, nonce: str) -> dict[str, bool]:
    payload = token.split(".")[1]
    claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
    return {
        "issuer": claims.get("iss") in ("https://accounts.google.com", "accounts.google.com"),
        "audience": claims.get("aud") == client_id,
        "not_expired": claims.get("exp", 0) > time.time(),
        "nonce": hmac.compare_digest(str(claims.get("nonce", "")), nonce),
        "subject": bool(claims.get("sub")),
        "email_verified": claims.get("email_verified") is True,
    }


async def finish_google(
    request: Request, settings: Settings, code: str | None, state: str | None
) -> HTMLResponse:
    log_run("google-callback")
    saved = request.cookies.get(cookie_name(settings), "").split(".")
    if len(saved) != 3 or not code or not state or not hmac.compare_digest(state, saved[0]):
        raise reject("The Google login did not match this browser. Start again.")
    if not settings.google_client_id or not settings.google_client_secret:
        raise reject("The Google settings are missing.")
    client_id = settings.google_client_id.get_secret_value()
    response = await http.send(
        "POST",
        "https://oauth2.googleapis.com/token",
        data={
            "grant_type": "authorization_code",
            "code": code,
            "client_id": client_id,
            "client_secret": settings.google_client_secret.get_secret_value(),
            "redirect_uri": callback_url(settings),
            "code_verifier": saved[2],
        },
    )
    if response.status_code != 200:
        raise reject(f"Google refused the code with status {response.status_code}.")
    checks = id_token_checks(response.json()["id_token"], client_id, saved[1])
    verdict = "passed" if all(checks.values()) else "FAILED"
    page = HTMLResponse(f"<h1>Google login {verdict}</h1><pre>{json.dumps(checks, indent=2)}</pre>")
    page.headers["Cache-Control"] = "no-store"
    page.headers["Referrer-Policy"] = "no-referrer"
    page.delete_cookie(
        cookie_name(settings), path="/", secure=settings.environment != "local", httponly=True
    )
    return page


def signature_is_valid(body: bytes, header: str, secret: str, now: float) -> bool:
    parts = [part.strip().split("=", 1) for part in header.split(",") if "=" in part]
    timestamp = next((value for name, value in parts if name == "t"), "")
    if not (timestamp.isascii() and timestamp.isdigit()):
        return False
    if abs(now - int(timestamp)) > WEBHOOK_TOLERANCE_SECONDS:
        return False
    expected = hmac.new(secret.encode(), timestamp.encode() + b"." + body, hashlib.sha256)
    digest = expected.hexdigest().encode()
    return any(hmac.compare_digest(digest, value.encode()) for name, value in parts if name == "v1")


async def receive_webhook(request: Request, settings: Settings, signature: str) -> None:
    log_run("webhook")
    secret = settings.stripe_webhook_secret
    body = await request.body()
    if not secret or not signature_is_valid(
        body, signature, secret.get_secret_value(), time.time()
    ):
        print("hosting-test webhook refused")
        raise reject("The signature is not valid.")
    event = json.loads(body)
    intent = event["data"]["object"]
    known = (intent.get("metadata") or {}).get("hosting_test") == settings.environment
    print(f"hosting-test webhook {event['type']} {'saved' if known else 'ignored'}")
    if known and not event["livemode"]:
        await request.scope["env"].IMAGES.put(
            f"hosting-test/webhook/{intent['id']}",
            event["type"],
            {"expirationTtl": RESULT_SECONDS},
        )
