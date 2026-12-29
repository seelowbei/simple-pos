from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import Settings


def test_settings_come_from_the_worker_environment() -> None:
    env = SimpleNamespace(ENVIRONMENT="staging", APP_ORIGIN="https://example.test")

    settings = Settings.from_env(env)

    assert settings.environment == "staging"
    assert settings.app_origin == "https://example.test"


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


def test_a_request_fails_without_settings(app: FastAPI) -> None:
    app.dependency_overrides.clear()

    response = TestClient(app, raise_server_exceptions=False).get("/api/health")

    assert response.status_code == 500
    assert response.json()["error"]["code"] == "INTERNAL_ERROR"
