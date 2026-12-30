import asyncio
from collections.abc import Callable, Iterator

import pytest
from fake_kv import FakeKV
from fastapi.testclient import TestClient
from rows import item, usage

from app.db.database import Database, Statement
from app.domain.item import MAX_ACTIVE_ITEMS, MAX_IMAGE_BYTES, MAX_ITEMS
from app.services import daily_limits

JPEG = b"\xff\xd8\xff\xe0 a photo"
OTHER_JPEG = b"\xff\xd8\xff\xe1 another photo"
JPEG_HEADERS = {"Content-Type": "image/jpeg"}
IMAGE_PATH = "/api/items/item/image"

OpenShop = Callable[..., TestClient]


def save(db: Database, *statements: Statement) -> None:
    asyncio.run(db.batch(statements))


def rows(db: Database, sql: str) -> list[tuple]:
    return [tuple(row.values()) for row in asyncio.run(db.fetch_all(Statement(sql)))]


def image_ids(db: Database) -> list[str | None]:
    return [image_id for (image_id,) in rows(db, "SELECT image_id FROM items")]


def upload(client: TestClient, image: bytes = JPEG, path: str = IMAGE_PATH):
    return client.put(path, content=image, headers=JPEG_HEADERS)


def upload_key(db: Database) -> str:
    return asyncio.run(daily_limits.owner_key(db, "image-uploads", "owner"))


def failure(response) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


@pytest.fixture
def shop(signed_in: TestClient, db: Database) -> TestClient:
    save(db, item())
    return signed_in


def test_a_new_item_is_returned_and_listed(signed_in: TestClient) -> None:
    body = {"name": " Kopi O ", "sku": "DR-01", "price_cents": 160}

    response = signed_in.post("/api/items", json=body)

    created = response.json()
    assert response.status_code == 201
    assert created == {
        "id": created["id"],
        "name": "Kopi O",
        "sku": "DR-01",
        "price_cents": 160,
        "image_url": None,
        "active": True,
    }
    assert signed_in.get("/api/items").json() == [created]


def test_items_are_listed_by_name_and_include_hidden_ones(
    signed_in: TestClient, db: Database
) -> None:
    save(
        db,
        item(id="1", name="Teh"),
        item(id="2", name="kopi", active=0),
        item(id="3", name="Bao"),
    )

    listed = signed_in.get("/api/items").json()

    assert [(i["name"], i["active"]) for i in listed] == [
        ("Bao", True),
        ("kopi", False),
        ("Teh", True),
    ]


@pytest.mark.parametrize(
    "changes",
    [
        {"name": "Teh"},
        {"sku": None},
        {"price_cents": 200},
        {"active": False},
        {"name": "Teh", "sku": "B", "price_cents": 1, "active": False},
        {},
    ],
)
def test_an_edit_changes_only_the_fields_sent(
    signed_in: TestClient, db: Database, changes: dict
) -> None:
    save(db, item(sku="A"))
    before = signed_in.get("/api/items").json()[0]

    response = signed_in.patch("/api/items/item", json=changes)

    assert (response.status_code, response.json()) == (200, before | changes)
    assert signed_in.get("/api/items").json() == [before | changes]


def test_an_item_can_be_free(signed_in: TestClient) -> None:
    created = signed_in.post("/api/items", json={"name": "Tap water", "price_cents": 0})

    assert (created.status_code, created.json()["price_cents"]) == (201, 0)


def fill(db: Database, owner_id: str = "owner") -> None:
    save(db, *(item(id=f"{owner_id}-{n}", owner_id=owner_id) for n in range(MAX_ACTIVE_ITEMS)))


def test_hidden_items_count_towards_the_most_items_a_shop_can_have(
    signed_in: TestClient, open_shop: OpenShop, db: Database
) -> None:
    other = open_shop(id="other")
    save(db, *(item(id=str(number), active=0) for number in range(MAX_ITEMS - 1)))
    body = {"name": "Teh", "price_cents": 160}
    assert signed_in.post("/api/items", json=body).status_code == 201

    refused = signed_in.post("/api/items", json=body)

    assert failure(refused) == (429, "LIMIT_REACHED")
    assert "500 items, including hidden ones" in refused.json()["error"]["message"]
    assert len(signed_in.get("/api/items").json()) == MAX_ITEMS
    assert signed_in.patch("/api/items/0", json={"active": True}).status_code == 200
    assert other.post("/api/items", json=body).status_code == 201


def test_a_full_shop_cannot_add_an_item_until_one_is_hidden(
    signed_in: TestClient, open_shop: OpenShop, db: Database
) -> None:
    other = open_shop(id="other")
    fill(db)
    body = {"name": "Teh", "price_cents": 160}

    assert failure(signed_in.post("/api/items", json=body)) == (429, "LIMIT_REACHED")
    assert len(signed_in.get("/api/items").json()) == MAX_ACTIVE_ITEMS
    assert other.post("/api/items", json=body).status_code == 201

    signed_in.delete("/api/items/owner-0")
    assert signed_in.post("/api/items", json=body).status_code == 201
    assert failure(signed_in.post("/api/items", json=body)) == (429, "LIMIT_REACHED")


def test_a_full_shop_cannot_show_a_hidden_item(signed_in: TestClient, db: Database) -> None:
    fill(db)
    save(db, item(id="hidden", active=0))
    path = "/api/items/hidden"

    refused = signed_in.patch(path, json={"name": "Teh", "active": True})

    assert failure(refused) == (429, "LIMIT_REACHED")
    assert rows(db, "SELECT name, active FROM items WHERE id = 'hidden'") == [("Kopi O", 0)]
    assert signed_in.patch(path, json={"name": "Teh"}).status_code == 200
    assert signed_in.patch("/api/items/owner-0", json={"active": True}).status_code == 200
    assert failure(signed_in.patch("/api/items/gone", json={"active": True})) == (404, "NOT_FOUND")

    signed_in.delete("/api/items/owner-0")
    assert signed_in.patch(path, json={"active": True}).json()["active"] is True


def test_a_hidden_item_keeps_its_image_and_can_be_shown_again(shop: TestClient, kv: FakeKV) -> None:
    url = upload(shop).json()["image_url"]

    hidden = shop.delete("/api/items/item")

    assert (hidden.status_code, hidden.json()["active"]) == (200, False)
    assert hidden.json()["image_url"] == url
    assert len(kv.files) == 1
    assert shop.patch("/api/items/item", json={"active": True}).json()["active"] is True


def test_an_uploaded_image_can_be_downloaded(shop: TestClient, db: Database, kv: FakeKV) -> None:
    uploaded = upload(shop)

    [image_id] = image_ids(db)
    assert uploaded.status_code == 200
    assert uploaded.json()["image_url"] == f"/api/images/{image_id}"
    assert kv.files == {f"owner/{image_id}": JPEG}

    image = shop.get(uploaded.json()["image_url"])
    assert (image.status_code, image.content) == (200, JPEG)
    assert image.headers["content-type"] == "image/jpeg"
    assert image.headers["x-content-type-options"] == "nosniff"
    assert image.headers["cache-control"] == "private, max-age=31536000, immutable"


def test_a_replaced_image_gets_a_new_id_and_the_old_file_is_deleted_last(
    shop: TestClient, db: Database, kv: FakeKV
) -> None:
    upload(shop)
    [old] = image_ids(db)
    kv.calls.clear()

    upload(shop, OTHER_JPEG)

    [new] = image_ids(db)
    assert new != old
    assert kv.files == {f"owner/{new}": OTHER_JPEG}
    assert kv.calls == ["put", "delete"]


def test_a_removed_image_is_deleted(shop: TestClient, db: Database, kv: FakeKV) -> None:
    url = upload(shop).json()["image_url"]

    removed = shop.delete(IMAGE_PATH)

    assert (removed.status_code, removed.json()["image_url"]) == (200, None)
    assert (image_ids(db), kv.files) == ([None], {})
    assert failure(shop.get(url)) == (404, "NOT_FOUND")


def test_removing_a_missing_image_does_nothing(shop: TestClient, kv: FakeKV) -> None:
    assert shop.delete(IMAGE_PATH).status_code == 200
    assert kv.calls == []


def test_an_upload_that_cannot_be_stored_leaves_the_item_as_it_was(
    shop: TestClient, db: Database, kv: FakeKV
) -> None:
    upload(shop)
    before = image_ids(db)
    kv.failing = {"put"}

    assert failure(upload(shop, OTHER_JPEG)) == (503, "IMAGE_FAILED")
    assert image_ids(db) == before
    assert kv.files == {f"owner/{before[0]}": JPEG}


def test_an_old_file_that_cannot_be_deleted_is_logged(
    shop: TestClient, db: Database, kv: FakeKV, caplog: pytest.LogCaptureFixture
) -> None:
    upload(shop)
    [old] = image_ids(db)
    kv.failing = {"delete"}

    replaced = upload(shop, OTHER_JPEG)

    [new] = image_ids(db)
    assert replaced.json()["image_url"] == f"/api/images/{new}"
    assert kv.files.keys() == {f"owner/{old}", f"owner/{new}"}
    assert caplog.messages == [
        f"Could not delete item image {old}: KV DELETE failed: 429 Too Many Requests"
    ]


def test_a_removal_clears_the_item_before_the_file(
    shop: TestClient, db: Database, kv: FakeKV, caplog: pytest.LogCaptureFixture
) -> None:
    upload(shop)
    [old] = image_ids(db)
    kv.failing = {"delete"}

    assert failure(shop.delete(IMAGE_PATH)) == (503, "IMAGE_FAILED")
    assert image_ids(db) == [None]
    assert old in caplog.text


def test_a_file_is_kept_and_logged_if_the_item_update_fails(
    shop: TestClient,
    db: Database,
    kv: FakeKV,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    batch = db.batch

    async def fail_updates(statements):
        if any("UPDATE items" in statement.sql for statement in statements):
            raise RuntimeError("D1_ERROR")
        return await batch(statements)

    monkeypatch.setattr(db, "batch", fail_updates)

    assert failure(upload(shop)) == (500, "INTERNAL_ERROR")
    [file] = kv.files
    assert f"Item image {file.removeprefix('owner/')} may be unused" in caplog.text


def test_an_image_that_cannot_be_read(shop: TestClient, kv: FakeKV) -> None:
    url = upload(shop).json()["image_url"]
    kv.failing = {"get"}

    assert failure(shop.get(url)) == (503, "IMAGE_FAILED")


@pytest.mark.parametrize(
    ("image", "content_type"),
    [
        (JPEG, "image/png"),
        (JPEG, "image/jpeg2"),
        (JPEG, None),
        (b"", "image/jpeg"),
        (b"\xff\xd8", "image/jpeg"),
        (b"\x89PNG\r\n\x1a\n", "image/jpeg"),
        (JPEG.ljust(MAX_IMAGE_BYTES + 1), "image/jpeg"),
    ],
)
def test_bad_images_are_refused_and_not_counted(
    shop: TestClient, db: Database, kv: FakeKV, image: bytes, content_type: str | None
) -> None:
    headers = {"Content-Type": content_type} if content_type else {}

    response = shop.put(IMAGE_PATH, content=image, headers=headers)

    assert failure(response) == (422, "IMAGE_INVALID")
    assert (kv.calls, rows(db, "SELECT * FROM usage_counters")) == ([], [])


def test_the_largest_image_and_a_content_type_parameter_are_accepted(shop: TestClient) -> None:
    headers = {"Content-Type": "Image/JPEG; q=1"}

    response = shop.put(IMAGE_PATH, content=JPEG.ljust(MAX_IMAGE_BYTES), headers=headers)

    assert response.status_code == 200


def request_upload(app, client: TestClient, headers: dict[str, str]) -> tuple[int, int]:
    """Send 1 MB in 10 KB chunks, and return the status and how many chunks were read."""
    read = 0
    statuses = []

    async def receive() -> dict:
        nonlocal read
        read += 1
        return {"type": "http.request", "body": JPEG.ljust(10_000), "more_body": read < 100}

    async def send(message: dict) -> None:
        if message["type"] == "http.response.start":
            statuses.append(message["status"])

    request = client.build_request("PUT", IMAGE_PATH, headers=JPEG_HEADERS | headers)
    raw = [(k.lower(), v) for k, v in request.headers.raw if k.lower() != b"content-length"]
    raw += [(k.lower().encode(), v.encode()) for k, v in headers.items()]
    scope = {
        "type": "http",
        "http_version": "1.1",
        "method": "PUT",
        "scheme": "http",
        "path": IMAGE_PATH,
        "raw_path": IMAGE_PATH.encode(),
        "query_string": b"",
        "headers": raw,
    }
    asyncio.run(app(scope, receive, send))
    return statuses[0], read


@pytest.mark.parametrize(
    ("headers", "chunks"), [({"content-length": "1000000"}, 0), ({}, 11)], ids=["declared", "not"]
)
def test_the_rest_of_a_large_body_is_not_read(
    app, shop: TestClient, headers: dict[str, str], chunks: int
) -> None:
    assert request_upload(app, shop, headers) == (422, chunks)


@pytest.fixture
def fixed_day(monkeypatch: pytest.MonkeyPatch) -> Iterator[str]:
    day = "2026-01-01"
    monkeypatch.setattr(daily_limits, "singapore_day", lambda moment: day)
    yield day


def test_uploads_are_limited_to_50_a_day_for_each_shop(
    shop: TestClient, open_shop: OpenShop, db: Database, kv: FakeKV, fixed_day: str
) -> None:
    other = open_shop(id="other")
    save(
        db,
        item(id="other-item", owner_id="other"),
        usage(key=upload_key(db), day=fixed_day, count=49, max_count=50),
    )
    assert upload(shop).status_code == 200
    files = dict(kv.files)

    assert failure(upload(shop, OTHER_JPEG)) == (429, "LIMIT_REACHED")
    assert kv.files == files
    assert upload(other, path="/api/items/other-item/image").status_code == 200


def test_another_shops_items_and_images_are_not_found(
    shop: TestClient, open_shop: OpenShop, db: Database, kv: FakeKV
) -> None:
    url = upload(shop).json()["image_url"]
    before = shop.get("/api/items").json()
    files = dict(kv.files)
    other = open_shop(id="other")

    assert other.get("/api/items").json() == []
    for response in (
        other.patch("/api/items/item", json={"name": "Mine"}),
        other.patch("/api/items/item", json={}),
        other.delete("/api/items/item"),
        upload(other),
        other.delete(IMAGE_PATH),
        other.get(url),
    ):
        assert failure(response) == (404, "NOT_FOUND")
    assert (shop.get("/api/items").json(), kv.files) == (before, files)
    assert rows(db, "SELECT key FROM usage_counters") == [(upload_key(db),)]


def test_an_image_id_that_is_too_long_for_a_key_is_refused(signed_in: TestClient) -> None:
    assert failure(signed_in.get(f"/api/images/{'a' * 65}")) == (422, "VALIDATION")


def test_the_demo_shop_can_edit_items_but_not_images(
    open_shop: OpenShop, db: Database, kv: FakeKV
) -> None:
    demo = open_shop(id="demo", google_sub=None, is_demo=1)
    save(db, item(owner_id="demo", image_id="kopi-o"))

    assert demo.get("/api/items").json()[0]["image_url"] == "/demo-items/kopi-o.svg"
    edited = demo.patch("/api/items/item", json={"price_cents": 200})
    assert (edited.status_code, edited.json()["price_cents"]) == (200, 200)
    assert demo.post("/api/items", json={"name": "Teh", "price_cents": 1}).status_code == 201
    assert demo.delete("/api/items/item").status_code == 200

    for response in (upload(demo), upload(demo, b"not a photo"), demo.delete(IMAGE_PATH)):
        assert failure(response) == (403, "DEMO_LOCKED")
    assert kv.calls == []
    assert rows(db, "SELECT image_id FROM items WHERE id = 'item'") == [("kopi-o",)]


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("GET", "/api/items"),
        ("POST", "/api/items"),
        ("PATCH", "/api/items/item"),
        ("DELETE", "/api/items/item"),
        ("PUT", IMAGE_PATH),
        ("DELETE", IMAGE_PATH),
        ("GET", "/api/images/image"),
    ],
)
def test_every_route_needs_a_session_and_the_right_origin(
    client: TestClient, shop: TestClient, method: str, path: str
) -> None:
    body = {"name": "Kopi", "price_cents": 1} if method in ("POST", "PATCH") else None
    origin = {"Origin": "http://localhost:5173"}

    assert failure(client.request(method, path, json=body, headers=origin)) == (
        401,
        "NOT_SIGNED_IN",
    )
    if method != "GET":
        foreign = {"Origin": "https://example.test"}
        response = shop.request(method, path, json=body, headers=foreign)
        assert failure(response) == (403, "BAD_ORIGIN")
