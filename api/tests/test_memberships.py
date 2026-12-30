import asyncio
from collections.abc import Callable
from typing import Any

import pytest
from fake_google import FakeGoogle
from fastapi import FastAPI
from fastapi.testclient import TestClient
from rows import membership, order, owner, session, user
from test_accounts import delete
from test_auth import google, sign_in  # noqa: F401
from test_demo_reset import sale, save, table

from app.db.database import ConstraintError, Database
from app.services.sessions import hash_session_id

type OpenShop = Callable[..., TestClient]

ORIGIN_HEADER = {"Origin": "http://localhost:5173"}


def me(client: TestClient) -> Any:
    return client.get("/api/me").json()


def join(db: Database, shop_id: str, user_id: str, **values: Any) -> None:
    save(db, membership(shop_id=shop_id, user_id=user_id, role="cashier", **values))


def move_session(db: Database, user_id: str, shop_id: str) -> None:
    save(db, session(id_hash=hash_session_id("moved"), user_id=user_id, shop_id=shop_id))


def test_an_owner_from_before_memberships_keeps_the_shop(
    client: TestClient,
    google: FakeGoogle,  # noqa: F811
    db: Database,
) -> None:
    old = owner(id="old", google_sub="google-sub-1", shop_name="Old Kopi", next_order_no=7)
    save(db, old)

    sign_in(client, google)
    sign_in(client, google)

    assert me(client)["shop"]["id"] == "old"
    assert me(client)["shop"]["shop_name"] == "Old Kopi"
    [shop] = table(db, "owners")
    assert shop["next_order_no"] == 7
    [member] = table(db, "memberships")
    assert (member["shop_id"], member["role"], member["joined_at"]) == (
        "old",
        "owner",
        shop["created_at"],
    )


def test_a_session_from_before_memberships_must_sign_in_again(
    client: TestClient, db: Database
) -> None:
    save(db, owner())
    old = "INSERT INTO sessions VALUES (?, 'owner', '2099-01-01T00:00:00Z')"
    db._binding.connection.execute(old, (hash_session_id("old"),))

    assert client.get("/api/me", headers={"Cookie": "session=old"}).status_code == 401


def test_signing_in_opens_the_own_shop_before_one_joined_earlier(
    client: TestClient,
    google: FakeGoogle,  # noqa: F811
    db: Database,
) -> None:
    save(db, owner(id="other", google_sub="other", shop_name="Teh House"))
    sign_in(client, google)
    [person] = table(db, "users")
    join(db, "other", person["id"], joined_at="2020-01-01T00:00:00Z")

    sign_in(client, google)

    assert me(client)["shop"]["role"] == "owner"
    assert [(shop["shop_name"], shop["role"]) for shop in me(client)["shops"]] == [
        ("owner@example.test", "owner"),
        ("Teh House", "cashier"),
    ]


@pytest.mark.parametrize(
    ("method", "path"),
    [("GET", "/items"), ("GET", "/orders"), ("GET", "/settings"), ("POST", "/items")],
)
def test_only_the_owner_role_opens_owner_routes(
    open_shop: OpenShop, app: FastAPI, db: Database, method: str, path: str
) -> None:
    open_shop(id="shop")
    open_shop(id="helper")
    join(db, "shop", "user-helper")
    move_session(db, "user-helper", "shop")
    cashier = TestClient(app, cookies={"session": "moved"}, headers=ORIGIN_HEADER)

    assert me(cashier)["shop"]["role"] == "cashier"
    refused = cashier.request(method, f"/api{path}", json={"name": "Kopi", "price_cents": 1})
    assert refused.status_code == 401
    assert table(db, "items") == []


def test_a_session_without_a_membership_has_no_shop(
    open_shop: OpenShop, app: FastAPI, db: Database
) -> None:
    open_shop(id="shop")
    open_shop(id="stranger")
    move_session(db, "user-stranger", "shop")
    stranger = TestClient(app, cookies={"session": "moved"}, headers=ORIGIN_HEADER)

    assert me(stranger)["shop"] is None
    assert [shop["id"] for shop in me(stranger)["shops"]] == ["stranger"]
    assert stranger.get("/api/items").status_code == 401
    assert stranger.post("/api/auth/logout").status_code == 204


def test_a_demo_role_only_works_in_the_demo_shop(
    open_shop: OpenShop, client: TestClient, db: Database
) -> None:
    open_shop(id="shop")
    save(
        db,
        session(id_hash=hash_session_id("fake"), user_id=None, shop_id="shop", demo_role="owner"),
    )

    assert client.get("/api/items", headers={"Cookie": "session=fake"}).status_code == 401


def test_deleting_an_account_keeps_other_shops_and_their_members(
    open_shop: OpenShop, db: Database
) -> None:
    leaving = open_shop(id="leaving")
    open_shop(id="shop")
    join(db, "shop", "user-leaving")
    join(db, "leaving", "user-shop")
    save(db, *sale("sold", "shop", sold_by_user_id="user-leaving"))

    assert delete(leaving).status_code == 204

    assert [row["id"] for row in table(db, "owners")] == ["shop"]
    assert [row["id"] for row in table(db, "users")] == ["user-shop"]
    [member] = table(db, "memberships")
    assert (member["shop_id"], member["user_id"]) == ("shop", "user-shop")
    [sold] = table(db, "orders")
    assert (sold["id"], sold["sold_by_user_id"]) == ("sold-order", None)


def test_deleting_works_while_another_shop_is_open(
    open_shop: OpenShop, app: FastAPI, db: Database
) -> None:
    open_shop(id="shop")
    open_shop(id="helper")
    save(db, *sale("kept", "shop"), order(id="own", owner_id="helper", order_no=2))
    join(db, "shop", "user-helper")
    move_session(db, "user-helper", "shop")

    client = TestClient(app, cookies={"session": "moved"}, headers=ORIGIN_HEADER)
    assert delete(client).status_code == 204

    assert [row["id"] for row in table(db, "owners")] == ["shop"]
    assert [row["id"] for row in table(db, "orders")] == ["kept-order"]


def test_an_account_with_an_old_session_can_be_deleted(signed_in: TestClient, db: Database) -> None:
    db._binding.connection.execute("INSERT INTO sessions VALUES ('old', 'owner', '2099')")

    assert delete(signed_in).status_code == 204
    assert table(db, "sessions") == table(db, "owners") == table(db, "users") == []


@pytest.mark.parametrize(
    ("values", "detail"),
    [
        ({"shop_id": "one", "user_id": "user-two"}, "memberships.shop_id"),
        ({"shop_id": "two", "user_id": "user-one"}, "memberships.user_id"),
    ],
)
def test_a_shop_has_one_owner_and_a_person_owns_one_shop(
    db: Database, values: dict[str, str], detail: str
) -> None:
    save(
        db,
        owner(id="one", google_sub="one"),
        owner(id="two", google_sub="two"),
        user(id="user-one", google_sub="one"),
        user(id="user-two", google_sub="two"),
        membership(shop_id="one", user_id="user-one"),
    )

    with pytest.raises(ConstraintError) as error:
        asyncio.run(db.batch([membership(**values)]))

    assert (error.value.kind, error.value.detail) == ("UNIQUE", detail)
