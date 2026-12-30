import asyncio
from collections.abc import Callable
from typing import Any

import pytest
from fake_kv import FakeKV
from fastapi.testclient import TestClient
from rows import attempt, item, order, session
from test_demo_reset import TABLES, sale, save, table

from app.db.database import Database
from app.db.shop_data import delete_shop

type OpenShop = Callable[..., TestClient]

CONFIRMED = {"confirm": "DELETE"}


def delete(client: TestClient, body: Any = CONFIRMED) -> Any:
    return client.request("DELETE", "/api/me", json=body)


def everything(db: Database) -> dict[str, list]:
    return {name: table(db, name) for name in TABLES}


def error_code(response: Any) -> str:
    return response.json()["error"]["code"]


def test_deleting_removes_the_shop_and_leaves_others(
    open_shop: OpenShop, db: Database, kv: FakeKV
) -> None:
    other = open_shop(id="other")
    save(db, *sale("other", "other"), item(id="other-photo", owner_id="other", image_id="kept"))
    kv.files["other/kept"] = b"photo"
    before = everything(db)
    mine = open_shop(id="mine")
    save(
        db,
        *sale("mine", "mine"),
        item(id="mine-photo", owner_id="mine", image_id="photo"),
        item(id="mine-hidden", owner_id="mine", image_id="hidden", active=0),
        session(id_hash="mine-other-device", user_id="user-mine", shop_id="mine"),
    )
    kv.files |= {"mine/photo": b"photo", "mine/hidden": b"photo"}

    response = delete(mine)

    assert response.status_code == 204
    assert "session=" in response.headers["set-cookie"]
    assert "Max-Age=0" in response.headers["set-cookie"]
    assert everything(db) == before
    assert kv.files == {"other/kept": b"photo"}
    assert other.get("/api/me").status_code == 200


def test_the_old_session_and_invoice_link_stop_working(open_shop: OpenShop, db: Database) -> None:
    mine = open_shop(id="mine")
    save(db, *sale("mine", "mine"))
    link = {"X-Invoice-Token": "mine-token"}
    assert mine.get("/api/public/invoice", headers=link).status_code == 200

    delete(mine)

    assert mine.get("/api/public/invoice", headers=link).status_code == 404
    again = mine.get("/api/me", headers={"Cookie": "session=session-mine"})
    assert error_code(again) == "NOT_SIGNED_IN"


@pytest.mark.parametrize("status", ["creating", "open", "failed"])
def test_a_live_stripe_payment_blocks_deleting(
    signed_in: TestClient, db: Database, kv: FakeKV, status: str
) -> None:
    save(db, *sale("mine", "owner"), item(id="photo", image_id="photo"))
    save(db, order(id="live", order_no=2, idempotency_key="2"))
    save(db, attempt(order_id="live", status=status))
    kv.files["owner/photo"] = b"photo"
    before = everything(db)

    response = delete(signed_in)

    assert (response.status_code, error_code(response)) == (409, "PAYMENTS_PENDING")
    assert everything(db) == before
    assert kv.files == {"owner/photo": b"photo"}


def test_a_photo_that_cannot_be_deleted_does_not_keep_the_account(
    signed_in: TestClient, db: Database, kv: FakeKV, caplog: Any
) -> None:
    save(db, item(image_id="photo"))
    kv.failing.add("delete")

    assert delete(signed_in).status_code == 204
    assert table(db, "owners") == []
    assert "Could not delete image photo" in caplog.text


@pytest.mark.parametrize("body", [None, {}, {"confirm": "delete"}, CONFIRMED | {"id": "other"}])
def test_deleting_must_be_confirmed(signed_in: TestClient, db: Database, body: Any) -> None:
    response = delete(signed_in, body)

    assert (response.status_code, error_code(response)) == (422, "VALIDATION")
    assert len(table(db, "owners")) == 1


def test_another_site_cannot_delete_the_account(signed_in: TestClient, db: Database) -> None:
    signed_in.headers["Origin"] = "https://other.cellow.space"

    assert error_code(delete(signed_in)) == "BAD_ORIGIN"
    assert len(table(db, "owners")) == 1


def test_the_demo_shop_cannot_be_deleted(open_shop: OpenShop, db: Database) -> None:
    demo = open_shop(id="demo", is_demo=1, google_sub=None)
    save(db, *sale("demo", "demo"))
    before = everything(db)

    assert error_code(delete(demo)) == "DEMO_LOCKED"
    asyncio.run(db.batch(delete_shop("demo")))
    assert everything(db) == before
