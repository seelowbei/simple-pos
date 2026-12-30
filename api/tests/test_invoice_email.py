import asyncio
from collections.abc import Callable
from datetime import UTC, datetime
from html.parser import HTMLParser
from typing import Any

import pytest
from fake_mailjet import API_KEY, SECRET_KEY, FakeMailjet
from fastapi import FastAPI
from fastapi.testclient import TestClient
from rows import invoice, item, order, order_line, owner, promo, refund, usage

from app.clients import http
from app.clients.mailjet import Mailjet
from app.config import Settings
from app.db.database import Database, Param, Statement
from app.dependencies import get_settings
from app.domain.errors import ErrorCode
from app.domain.times import singapore_day
from app.errors import AppError
from app.services import invoices
from app.services.daily_limits import owner_key

TOKEN = "a-token-that-only-the-customer-has"
ADDRESS = "customer@example.test"
ORIGINS = {
    "local": "http://localhost:5173",
    "staging": "https://staging.example.test",
    "production": "https://pos.example.test",
}


def settings_for(environment: str, **values: Any) -> Settings:
    defaults = {
        "sender_address": f"{environment}@example.test",
        "mailjet_api_key": API_KEY,
        "mailjet_secret_key": SECRET_KEY,
    }
    return Settings(environment=environment, app_origin=ORIGINS[environment], **defaults | values)


@pytest.fixture
def mailjet(monkeypatch: pytest.MonkeyPatch) -> FakeMailjet:
    mailjet = FakeMailjet()
    monkeypatch.setattr(http, "send", mailjet.send)
    return mailjet


@pytest.fixture
def use(app: FastAPI, mailjet: FakeMailjet) -> Callable[..., None]:
    def use(environment: str, **values: Any) -> None:
        async def test_settings() -> Settings:
            return settings_for(environment, **values)

        app.dependency_overrides[get_settings] = test_settings

    return use


@pytest.fixture
def live(use: Callable[..., None]) -> None:
    use("production")


def save(db: Database, *statements: Statement) -> None:
    asyncio.run(db.batch(statements))


def save_invoice(db: Database, *, shop: dict | None = None, **values: Param) -> None:
    paid = {"status": "paid", "payment_method": "cash", "paid_at": "2026-01-01T00:05:00Z"}
    save(db, owner(**shop or {}), order(**paid), invoice(**{"token": TOKEN} | values))


def send(client: TestClient, address: str = ADDRESS, token: str = TOKEN) -> Any:
    return client.post(
        "/api/public/invoice/email", json={"email": address}, headers={"X-Invoice-Token": token}
    )


def email_count(db: Database) -> int:
    row = asyncio.run(db.fetch_one(Statement("SELECT email_count FROM invoices")))
    return row["email_count"]


def error_code(response: Any) -> tuple[int, str]:
    return response.status_code, response.json()["error"]["code"]


@pytest.mark.usefixtures("live")
def test_an_email_holds_the_whole_invoice(
    client: TestClient, db: Database, mailjet: FakeMailjet
) -> None:
    save(
        db,
        owner(),
        item(),
        item(id="item-2"),
        promo(),
        order(
            status="paid",
            payment_method="paynow_stripe",
            paid_at="2026-01-01T00:05:00Z",
            subtotal_cents=125000,
            discount_percent=10,
            discount_cents=12500,
            promo_code_id="promo",
            promo_code="SAVE5",
            promo_cents=72500,
            total_cents=40000,
            gst_registered=1,
            gst_reg_no="M90000001A",
            shop_address="1 Test Road\nSingapore 000001",
            gst_rate_bp=950,
            gst_cents=3470,
            refunded_cents=500,
            refunded_gst_cents=43,
        ),
        order_line(name="Kopi O", unit_price_cents=500, qty=10),
        order_line(
            id="line-2", line_no=2, item_id="item-2", name="Teh", unit_price_cents=120000, qty=1
        ),
        invoice(token=TOKEN, invoice_no=12, issued_at="2026-12-29T16:05:00Z"),
        refund(gst_cents=43, created_at="2026-12-30T04:30:00Z"),
    )

    response = send(client)

    assert (response.status_code, response.json()) == (200, {"emails_left": 2})
    assert mailjet.requests == [
        ("POST", "https://api.mailjet.com/v3.1/send", (API_KEY, SECRET_KEY))
    ]
    [message] = mailjet.messages
    text, html = message.pop("TextPart"), message.pop("HTMLPart")
    assert message == {
        "From": {"Email": "production@example.test", "Name": "Kopi Shop via Simple POS"},
        "To": [{"Email": ADDRESS}],
        "Subject": "Invoice INV-000012 from Kopi Shop",
        "TrackClicks": "disabled",
        "TrackOpens": "disabled",
    }
    assert text == (
        "Kopi Shop\n1 Test Road Singapore 000001\nGST reg. no. M90000001A\n\n"
        "Tax invoice INV-000012\n30 Dec 2026, 12:05 am\n\n"
        "Kopi O, 10 × $5.00: $50.00\nTeh, 1 × $1,200.00: $1,200.00\n\n"
        "Subtotal: $1,250.00\nDiscount 10%: -$125.00\nPromo SAVE5: -$725.00\n"
        "Total: $400.00\nGST 9.5%: $34.70\n\n"
        "Price payable includes GST. Paid by PayNow.\n\n"
        "Refund, 30 Dec 2026, 12:30 pm: -$5.00\nGST in refund: -$0.43\n\n"
        f"View this invoice:\nhttps://pos.example.test/invoice#{TOKEN}\n"
    )
    page = read_html(html)
    lines = [line for line in text.split("View this invoice")[0].splitlines() if line]
    cells = [cell for line in lines for cell in (line.rsplit(": ", 1) if "$" in line else [line])]
    assert page.text == [*cells, "View this invoice"]
    assert page.links == [f"https://pos.example.test/invoice#{TOKEN}"]


@pytest.mark.usefixtures("live")
def test_a_shop_without_gst_does_not_mention_it(
    client: TestClient, db: Database, mailjet: FakeMailjet
) -> None:
    save_invoice(db)
    save(db, item(), order_line(), refund())

    send(client)

    [message] = mailjet.messages
    for part in ("TextPart", "HTMLPart"):
        assert "Demo" not in message[part]
        assert "Paid by cash." in message[part]
        assert "Subtotal" not in message[part]
        assert "GST" not in message[part]
        assert "ax invoice" not in message[part]


class Page(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.text: list[str] = []
        self.tags: set[str] = set()
        self.links: list[str | None] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.tags.add(tag)
        if tag == "a":
            self.links.append(dict(attrs)["href"])

    def handle_data(self, data: str) -> None:
        self.text.append(data)


def read_html(html: str) -> Page:
    page = Page()
    page.feed(html)
    page.close()
    return page


@pytest.mark.usefixtures("live")
def test_shop_text_cannot_add_html(client: TestClient, db: Database, mailjet: FakeMailjet) -> None:
    attack = '<script>alert(1)</script><a href="https://evil.test">\'&amp;'
    save(
        db,
        owner(),
        item(),
        promo(),
        order(
            status="paid",
            payment_method="cash",
            paid_at="2026-01-01T00:05:00Z",
            shop_name=f"shop{attack}",
            shop_address=f"address{attack}",
            gst_registered=1,
            gst_reg_no=f"gst{attack}",
            gst_rate_bp=900,
            promo_code_id="promo",
            promo_code=f"promo{attack}",
        ),
        order_line(name=f"item{attack}"),
        invoice(token=TOKEN),
    )

    assert send(client).status_code == 200

    page = read_html(mailjet.messages[0]["HTMLPart"])
    shown = "\n".join(page.text)
    for field in ("shop", "address", "gst", "promo", "item"):
        assert f"{field}{attack}" in shown
    assert "script" not in page.tags
    assert page.links == [f"https://pos.example.test/invoice#{TOKEN}"]


@pytest.mark.usefixtures("live")
def test_line_breaks_are_removed_from_the_sender_name(
    client: TestClient, db: Database, mailjet: FakeMailjet
) -> None:
    save(
        db,
        owner(),
        order(
            status="paid",
            payment_method="cash",
            paid_at="2026-01-01T00:05:00Z",
            shop_name="Kopi\r\nBcc: a@example.test\u2028Shop",
        ),
        invoice(token=TOKEN),
    )

    send(client)

    name = mailjet.messages[0]["From"]["Name"]
    assert name == "Kopi Bcc: a@example.test Shop via Simple POS"


@pytest.mark.usefixtures("live")
def test_a_fourth_email_is_refused(client: TestClient, db: Database, mailjet: FakeMailjet) -> None:
    save_invoice(db)

    assert [send(client).json()["emails_left"] for _ in range(3)] == [2, 1, 0]

    assert error_code(send(client)) == (429, "LIMIT_REACHED")
    assert (len(mailjet.messages), email_count(db)) == (3, 3)
    shown = client.get("/api/public/invoice", headers={"X-Invoice-Token": TOKEN})
    assert shown.json()["emails_left"] == 0


def test_simultaneous_requests_cannot_pass_the_limit(
    db: Database, mailjet: FakeMailjet, monkeypatch: pytest.MonkeyPatch
) -> None:
    save_invoice(db, email_count=1)
    settings = settings_for("production")
    find = invoices.get_public
    all_read = asyncio.Barrier(6)

    async def find_together(db: Database, token: str) -> Any:
        """Hold every request until all of them have read the same count."""
        found = await find(db, token)
        await all_read.wait()
        return found

    monkeypatch.setattr(invoices, "get_public", find_together)

    async def send_together() -> list[Any]:
        sends = [
            invoices.email_copy(db, settings, Mailjet(settings), TOKEN, ADDRESS) for _ in range(6)
        ]
        return await asyncio.gather(*sends, return_exceptions=True)

    results = asyncio.run(send_together())

    refused = [result for result in results if isinstance(result, AppError)]
    assert sorted(result for result in results if isinstance(result, int)) == [0, 1]
    assert [error.code for error in refused] == [ErrorCode.LIMIT_REACHED] * 4
    assert (len(mailjet.messages), email_count(db)) == (2, 3)


@pytest.mark.usefixtures("live")
def test_each_invoice_has_its_own_limit(
    client: TestClient, db: Database, mailjet: FakeMailjet
) -> None:
    save_invoice(db, email_count=3)
    save(
        db,
        order(
            id="order-2",
            order_no=2,
            idempotency_key="two",
            status="paid",
            payment_method="cash",
            paid_at="2026-01-01T00:05:00Z",
        ),
        invoice(id="invoice-2", order_id="order-2", invoice_no=2, token="other"),
    )

    assert error_code(send(client)) == (429, "LIMIT_REACHED")
    assert send(client, token="other").json() == {"emails_left": 2}
    assert [message["Subject"] for message in mailjet.messages] == [
        "Invoice INV-000002 from Kopi Shop"
    ]


def second_invoice(token: str, **values: Param) -> list[Statement]:
    paid = {"status": "paid", "payment_method": "cash", "paid_at": "2026-01-01T00:05:00Z"}
    return [
        order(**{"id": token, "order_no": 2, "idempotency_key": token} | paid | values),
        invoice(
            **{"id": token, "order_id": token, "invoice_no": 2, "token": token} | values,
        ),
    ]


def emails_today(db: Database) -> list[int]:
    found = "SELECT count FROM usage_counters WHERE key LIKE 'invoice-emails:%'"
    return [row["count"] for row in asyncio.run(db.fetch_all(Statement(found)))]


def set_emails_today(db: Database, count: int) -> None:
    today = singapore_day(datetime.now(UTC))
    key = asyncio.run(owner_key(db, "invoice-emails", "owner"))
    save(db, usage(key=key, day=today, count=count, max_count=50))


@pytest.mark.usefixtures("live")
def test_an_owner_sends_50_invoice_emails_a_day(
    client: TestClient, db: Database, mailjet: FakeMailjet
) -> None:
    save_invoice(db)
    save(db, *second_invoice("second"), owner(id="other", google_sub="other"))
    save(db, *second_invoice("third", owner_id="other"))
    set_emails_today(db, 49)

    assert send(client).json() == {"emails_left": 2}
    refused = send(client, token="second")

    assert error_code(refused) == (429, "LIMIT_REACHED")
    assert "Try again tomorrow" in refused.json()["error"]["message"]
    shown = client.get("/api/public/invoice", headers={"X-Invoice-Token": "second"})
    assert shown.json()["emails_left"] == 3
    assert (len(mailjet.messages), emails_today(db)) == (1, [50])
    assert send(client, token="third").status_code == 200


@pytest.mark.usefixtures("live")
def test_an_email_over_the_invoice_limit_does_not_count_for_the_day(
    client: TestClient, db: Database, mailjet: FakeMailjet
) -> None:
    save_invoice(db, email_count=2)

    assert [send(client).status_code for _ in range(3)] == [200, 429, 429]

    assert (len(mailjet.messages), emails_today(db)) == (1, [1])


@pytest.mark.usefixtures("live")
def test_the_invoice_never_shows_the_shop_id(client: TestClient, db: Database) -> None:
    save_invoice(db)

    shown = client.get("/api/public/invoice", headers={"X-Invoice-Token": TOKEN})

    assert "owner_id" not in shown.json()


@pytest.mark.usefixtures("live")
def test_the_demo_shop_never_sends(client: TestClient, db: Database, mailjet: FakeMailjet) -> None:
    save_invoice(db, shop={"is_demo": 1})

    assert error_code(send(client)) == (403, "DEMO_LOCKED")
    assert (mailjet.requests, email_count(db)) == ([], 0)


@pytest.mark.usefixtures("live")
def test_an_unknown_token_sends_nothing(
    client: TestClient, db: Database, mailjet: FakeMailjet
) -> None:
    save_invoice(db)

    assert error_code(send(client, token="unknown")) == (404, "NOT_FOUND")
    assert (mailjet.requests, email_count(db)) == ([], 0)


@pytest.mark.usefixtures("live")
@pytest.mark.parametrize(
    "address",
    ["", "a", "a@b", "a b@example.test", "a@example.test\nBcc: b@example.test"]
    + ["a@example.test,b@example.test", f"{'a' * 250}@b.test"],
)
def test_a_bad_address_does_not_use_up_an_email(
    client: TestClient, db: Database, mailjet: FakeMailjet, address: str
) -> None:
    save_invoice(db)

    assert error_code(send(client, address)) == (422, "VALIDATION")
    assert (mailjet.requests, email_count(db)) == ([], 0)


def test_staging_emails_an_allowed_address(
    client: TestClient, db: Database, mailjet: FakeMailjet, use: Callable[..., None]
) -> None:
    use("staging", email_allowlist="other@example.test, Customer@example.test")
    save_invoice(db)

    assert send(client, "CUSTOMER@example.test").status_code == 200

    [message] = mailjet.messages
    assert message["From"]["Email"] == "staging@example.test"
    assert message["Subject"] == "[Staging] Invoice INV-000001 from Kopi Shop"
    assert f"https://staging.example.test/invoice#{TOKEN}" in message["TextPart"]


@pytest.mark.parametrize("allowlist", ["", "other@example.test", "other-customer@example.test"])
def test_staging_emails_no_other_address(
    client: TestClient,
    db: Database,
    mailjet: FakeMailjet,
    use: Callable[..., None],
    allowlist: str,
) -> None:
    use("staging", email_allowlist=allowlist)
    save_invoice(db)

    assert error_code(send(client)) == (502, "EMAIL_FAILED")
    assert (mailjet.requests, email_count(db)) == ([], 1)


def test_local_logs_the_request_and_sends_nothing(
    client: TestClient,
    db: Database,
    mailjet: FakeMailjet,
    use: Callable[..., None],
    caplog: pytest.LogCaptureFixture,
) -> None:
    use("local")
    save_invoice(db)

    response = send(client)

    assert (response.status_code, response.json()) == (200, {"emails_left": 2})
    assert mailjet.requests == []
    assert "An email was requested" in caplog.text
    assert_private(caplog)


@pytest.mark.usefixtures("live")
@pytest.mark.parametrize(
    ("status", "body", "failure", "logged"),
    [
        (400, {"Messages": [{"Status": "error"}]}, None, "returned 400"),
        (401, {"ErrorMessage": ADDRESS}, None, "returned 401"),
        (429, {}, None, "returned 429"),
        (500, "not json", None, "returned 500"),
        (200, {"Messages": [{"Status": "error"}]}, None, "was refused"),
        (200, {"Messages": []}, None, "could not be read"),
        (200, [], None, "could not be read"),
        (200, "not json", None, "could not be read"),
        (200, {}, http.ConnectionFailed("ReadTimeout"), "did not complete: ReadTimeout"),
    ],
)
def test_a_failed_send_counts_and_is_not_repeated(
    client: TestClient,
    db: Database,
    mailjet: FakeMailjet,
    caplog: pytest.LogCaptureFixture,
    status: int,
    body: Any,
    failure: Exception | None,
    logged: str,
) -> None:
    mailjet.status, mailjet.body, mailjet.failure = status, body, failure
    save_invoice(db)

    assert error_code(send(client)) == (502, "EMAIL_FAILED")
    assert (len(mailjet.requests), email_count(db)) == (1, 1)
    assert logged in caplog.text
    assert_private(caplog)


@pytest.mark.parametrize("name", ["mailjet_api_key", "mailjet_secret_key", "sender_address"])
def test_a_missing_setting_fails_the_send(
    client: TestClient, db: Database, mailjet: FakeMailjet, use: Callable[..., None], name: str
) -> None:
    use("production", **{name: None})
    save_invoice(db)

    assert error_code(send(client)) == (502, "EMAIL_FAILED")
    assert mailjet.requests == []


@pytest.mark.usefixtures("live")
def test_the_address_is_not_saved(client: TestClient, db: Database, mailjet: FakeMailjet) -> None:
    save_invoice(db)

    send(client)

    [saved] = asyncio.run(db.fetch_all(Statement("SELECT * FROM invoices")))
    assert ADDRESS not in str(saved)
    assert ADDRESS not in "".join(db._binding.connection.iterdump())


def assert_private(caplog: pytest.LogCaptureFixture) -> None:
    logs = " ".join(r.getMessage() for r in caplog.records if r.name.startswith("app"))
    for value in (ADDRESS, TOKEN, API_KEY, SECRET_KEY):
        assert value not in logs
