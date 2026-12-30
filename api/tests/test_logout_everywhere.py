from collections.abc import Callable
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from rows import insert, membership, session, user
from test_demo_reset import save, table

from app.db.database import Database, Statement
from app.services.sessions import hash_session_id

type OpenShop = Callable[..., TestClient]


def logout_everywhere(client: TestClient) -> Any:
    return client.post("/api/auth/logout-everywhere")


def old_session(owner_id: str) -> Statement:
    values = {"id_hash": f"old-{owner_id}", "owner_id": owner_id, "expires_at": "2099-01-01"}
    return insert("sessions", {}, values)


def sessions(db: Database) -> set[str]:
    return {row["id_hash"] for name in ("member_sessions", "sessions") for row in table(db, name)}


@pytest.fixture
def other_device(app: FastAPI, db: Database) -> Callable[..., TestClient]:
    """Sign a person in on one more device."""

    def other_device(name: str, **values: Any) -> TestClient:
        save(db, session(id_hash=hash_session_id(name), **values))
        return TestClient(
            app, headers={"Origin": "http://localhost:5173"}, cookies={"session": name}
        )

    return other_device


def test_every_session_of_the_person_ends_and_others_stay(
    open_shop: OpenShop, other_device: Callable[..., TestClient], db: Database
) -> None:
    other = open_shop(id="other")
    mine = open_shop(id="mine")
    tablet = other_device("tablet", user_id="user-mine", shop_id="mine")
    save(
        db,
        membership(shop_id="mine", user_id="user-other", role="cashier"),
        old_session("mine"),
        old_session("other"),
    )
    assert tablet.get("/api/me").status_code == 200

    response = logout_everywhere(mine)

    assert (response.status_code, response.content) == (204, b"")
    assert "session=" in response.headers["set-cookie"]
    assert "Max-Age=0" in response.headers["set-cookie"]
    reused = mine.get("/api/me", headers={"Cookie": "session=session-mine"})
    assert reused.status_code == 401
    assert tablet.get("/api/me").status_code == 401
    assert other.get("/api/me").status_code == 200
    assert sessions(db) == {hash_session_id("session-other"), "old-other"}


@pytest.mark.parametrize("shop_id", ["shop", None])
def test_a_cashier_or_a_person_without_a_shop_can_use_it(
    open_shop: OpenShop,
    other_device: Callable[..., TestClient],
    db: Database,
    shop_id: str | None,
) -> None:
    owner = open_shop(id="shop")
    save(db, user(id="helper", google_sub="helper", email="helper@example.test"))
    if shop_id:
        save(db, membership(shop_id=shop_id, user_id="helper", role="cashier"))
    save(db, old_session("shop"))
    phone = other_device("phone", user_id="helper", shop_id=shop_id)
    tablet = other_device("tablet", user_id="helper", shop_id=shop_id)

    assert logout_everywhere(phone).status_code == 204

    assert tablet.get("/api/me").status_code == 401
    assert owner.get("/api/me").status_code == 200
    assert "old-shop" in sessions(db)


def test_the_demo_shop_is_refused(open_shop: OpenShop, db: Database) -> None:
    demo = open_shop(id="demo", is_demo=1, google_sub=None)

    response = logout_everywhere(demo)

    assert (response.status_code, response.json()["error"]["code"]) == (403, "DEMO_LOCKED")
    assert demo.get("/api/me").status_code == 200


def test_another_site_cannot_use_it(signed_in: TestClient, db: Database) -> None:
    before = sessions(db)
    signed_in.headers["Origin"] = "https://other.cellow.space"

    response = logout_everywhere(signed_in)

    assert (response.status_code, response.json()["error"]["code"]) == (403, "BAD_ORIGIN")
    assert sessions(db) == before
