import asyncio
from collections.abc import Callable, Iterator

import pytest
from fake_d1 import FakeD1
from fake_kv import FakeKV
from fake_stripe import FakeStripe, stripe_settings
from fastapi import FastAPI
from fastapi.testclient import TestClient
from rows import owner, session

from app.clients import http
from app.config import Settings
from app.db.database import Database, Param
from app.db.images import ImageFiles
from app.dependencies import get_db, get_images, get_settings
from app.main import create_app
from app.services.sessions import hash_session_id

ORIGIN = "http://localhost:5173"


async def local_settings() -> Settings:
    return Settings(environment="local", app_origin=ORIGIN)


@pytest.fixture
def db() -> Iterator[Database]:
    d1 = FakeD1()
    yield Database(d1)
    d1.close()


@pytest.fixture
def kv() -> FakeKV:
    return FakeKV()


@pytest.fixture
def app(db: Database, kv: FakeKV) -> FastAPI:
    async def test_db() -> Database:
        return db

    async def test_images() -> ImageFiles:
        return ImageFiles(kv)

    app = create_app()
    app.dependency_overrides[get_settings] = local_settings
    app.dependency_overrides[get_db] = test_db
    app.dependency_overrides[get_images] = test_images
    return app


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app, raise_server_exceptions=False) as client:
        yield client


@pytest.fixture
def open_shop(app: FastAPI, db: Database) -> Callable[..., TestClient]:
    """Create a shop and return a client signed in to it. A second shop needs its own `id`."""

    def open_shop(**values: Param) -> TestClient:
        shop = {"id": "owner", **values}
        shop.setdefault("google_sub", f"sub-{shop['id']}")
        session_id = f"session-{shop['id']}"
        saved = session(id_hash=hash_session_id(session_id), owner_id=shop["id"])
        asyncio.run(db.batch([owner(**shop), saved]))
        return TestClient(
            app,
            raise_server_exceptions=False,
            headers={"Origin": ORIGIN},
            cookies={"session": session_id},
        )

    return open_shop


@pytest.fixture
def signed_in(open_shop: Callable[..., TestClient]) -> TestClient:
    return open_shop()


@pytest.fixture
def stripe(app: FastAPI, monkeypatch: pytest.MonkeyPatch) -> FakeStripe:
    async def test_settings() -> Settings:
        return stripe_settings()

    stripe = FakeStripe()
    monkeypatch.setattr(http, "send", stripe.send)
    app.dependency_overrides[get_settings] = test_settings
    return stripe
