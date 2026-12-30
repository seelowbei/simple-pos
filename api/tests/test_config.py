from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import STRIPE_API_URL, Settings

SECRETS = {
    "GOOGLE_CLIENT_ID": "fake-google-id",
    "GOOGLE_CLIENT_SECRET": "fake-google-secret",
    "STRIPE_SECRET_KEY": "sk_test_fake",
    "STRIPE_WEBHOOK_SECRET": "whsec_fake",
    "MAILJET_API_KEY": "fake-mailjet-key",
    "MAILJET_SECRET_KEY": "fake-mailjet-secret",
    "IP_HASH_KEY": "fake-hash-key",
    "DEMO_PAYNOW_TYPE": "uen",
    "DEMO_PAYNOW_VALUE": "fake-uen",
    "DEMO_STRIPE_ACCOUNT_ID": "acct_fake",
    "EMAIL_ALLOWLIST": "one@example.test, Two@Example.test,",
}


def make_env(environment: str = "staging", **values: str) -> SimpleNamespace:
    return SimpleNamespace(ENVIRONMENT=environment, APP_ORIGIN="https://example.test", **values)


def test_settings_come_from_the_worker_environment() -> None:
    env = make_env("staging", SENDER_ADDRESS="shop@example.test")

    settings = Settings.from_env(env)

    assert settings.environment == "staging"
    assert settings.app_origin == "https://example.test"
    assert settings.sender_address == "shop@example.test"


@pytest.mark.parametrize(
    "env",
    [
        None,
        SimpleNamespace(ENVIRONMENT="staging"),
        SimpleNamespace(APP_ORIGIN="https://example.test"),
        SimpleNamespace(ENVIRONMENT="other", APP_ORIGIN="https://example.test"),
    ],
)
def test_missing_or_unknown_settings_are_rejected(env: object) -> None:
    with pytest.raises(ValidationError):
        Settings.from_env(env)


def test_rejected_values_are_not_printed() -> None:
    env = SimpleNamespace(ENVIRONMENT="private-value", APP_ORIGIN="https://example.test")

    with pytest.raises(ValidationError) as error:
        Settings.from_env(env)

    assert "private-value" not in str(error.value)


def test_secrets_are_read_but_never_printed() -> None:
    settings = Settings.from_env(make_env(**SECRETS))

    assert settings.stripe_secret_key.get_secret_value() == "sk_test_fake"
    assert settings.demo_paynow_type == "uen"
    assert settings.email_allowlist == {"one@example.test", "two@example.test"}
    printed = f"{settings!r} {settings}"
    for value in [*SECRETS.values(), "one@example.test", "two@example.test"]:
        assert value not in printed


@pytest.mark.parametrize("environment", ["local", "staging", "production"])
def test_missing_or_blank_secrets_are_allowed(environment: str) -> None:
    missing = Settings.from_env(make_env(environment))
    blank = Settings.from_env(make_env(environment, **dict.fromkeys(SECRETS, " ")))

    assert missing == blank
    assert missing.stripe_secret_key is None
    assert missing.email_allowlist == frozenset()


def test_spaces_around_a_secret_are_removed() -> None:
    settings = Settings.from_env(make_env(IP_HASH_KEY=" fake-hash-key\n"))

    assert settings.ip_hash_key.get_secret_value() == "fake-hash-key"


@pytest.mark.parametrize("environment", ["local", "staging", "production"])
@pytest.mark.parametrize("key", ["sk_live_fake", "rk_live_fake", "pk_test_fake", "other"])
def test_only_stripe_test_keys_are_accepted(environment: str, key: str) -> None:
    with pytest.raises(ValidationError) as error:
        Settings.from_env(make_env(environment, STRIPE_SECRET_KEY=key))

    assert "must be a Stripe test key" in str(error.value)
    assert key not in str(error.value)


def test_only_local_can_replace_stripe() -> None:
    address = {"STRIPE_API_URL": "http://localhost:8809"}

    assert Settings.from_env(make_env("local")).stripe_api_url == STRIPE_API_URL
    assert (
        Settings.from_env(make_env("local", **address)).stripe_api_url == address["STRIPE_API_URL"]
    )
    for environment in ("staging", "production"):
        settings = Settings.from_env(make_env(environment, **address))
        assert settings.stripe_api_url == STRIPE_API_URL


def test_only_local_can_use_mailpit() -> None:
    address = {"MAILPIT_URL": "http://localhost:8025"}

    assert Settings.from_env(make_env("local")).mailpit_url is None
    assert Settings.from_env(make_env("local", **address)).mailpit_url == address["MAILPIT_URL"]
    for environment in ("staging", "production"):
        assert Settings.from_env(make_env(environment, **address)).mailpit_url is None


def test_an_unknown_paynow_type_is_rejected() -> None:
    with pytest.raises(ValidationError):
        Settings.from_env(make_env(DEMO_PAYNOW_TYPE="other"))


def test_email_settings_depend_on_the_environment() -> None:
    local = Settings.from_env(make_env("local", **SECRETS))
    staging = Settings.from_env(make_env("staging", **SECRETS))
    production = Settings.from_env(make_env("production", **SECRETS))

    assert local.mailjet_api_key is None
    assert local.mailjet_secret_key is None
    assert staging.mailjet_api_key and production.mailjet_api_key
    assert staging.email_allowlist
    assert not local.email_allowlist
    assert not production.email_allowlist


def test_the_example_file_lists_every_local_secret_without_values() -> None:
    text = (Path(__file__).parents[1] / ".dev.vars.example").read_text()
    lines = [line for line in text.splitlines() if line and not line.startswith("#")]
    not_local = {"MAILJET_API_KEY", "MAILJET_SECRET_KEY", "EMAIL_ALLOWLIST"}

    assert sorted(lines) == sorted(f"{name}=" for name in SECRETS.keys() - not_local)
    assert SECRETS.keys() == {
        name.upper()
        for name in Settings.model_fields.keys()
        - {"environment", "app_origin", "sender_address", "welcome_sender_address"}
        - {"stripe_api_url", "mailpit_url"}
    }


def test_a_live_stripe_key_never_reaches_the_response_or_the_log(
    app: FastAPI, caplog: pytest.LogCaptureFixture
) -> None:
    app.dependency_overrides.clear()

    async def with_env(scope, receive, send):
        await app({**scope, "env": make_env(STRIPE_SECRET_KEY="sk_live_fake")}, receive, send)

    response = TestClient(with_env, raise_server_exceptions=False).get("/api/health")

    assert response.status_code == 500
    assert "sk_live_fake" not in response.text + caplog.text


def test_a_request_fails_without_settings(app: FastAPI) -> None:
    app.dependency_overrides.clear()

    response = TestClient(app, raise_server_exceptions=False).get("/api/health")

    assert response.status_code == 500
    assert response.json()["error"]["code"] == "INTERNAL_ERROR"
