from collections.abc import Iterator

import pytest
from fake_d1 import FakeD1
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import Settings
from app.db.database import Database
from app.dependencies import get_db, get_settings
from app.main import create_app


async def local_settings() -> Settings:
    return Settings(environment="local", app_origin="http://localhost:5173")


@pytest.fixture
def db() -> Iterator[Database]:
    d1 = FakeD1()
    yield Database(d1)
    d1.close()


@pytest.fixture
def app(db: Database) -> FastAPI:
    async def test_db() -> Database:
        return db

    app = create_app()
    app.dependency_overrides[get_settings] = local_settings
    app.dependency_overrides[get_db] = test_db
    return app


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app, raise_server_exceptions=False) as client:
        yield client
