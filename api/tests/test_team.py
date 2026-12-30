import asyncio
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import ANY

import pytest
from fake_google import CLIENT_ID, CLIENT_SECRET, FakeGoogle
from fake_mailjet import API_KEY, SECRET_KEY, FakeMailjet
from fastapi import FastAPI
from fastapi.testclient import TestClient
from rows import invitation, membership, owner, session, usage, user
from test_accounts import error_code
from test_auth import use_settings
from test_demo_reset import TABLES, save, table
from test_memberships import me
from test_welcome_email import google, mailjet  # noqa: F401

from app import cookies
from app.clients.mailjet import Mailjet
from app.config import Settings
from app.db.database import Database, Statement
from app.domain.invitation_email import write_invitation_email
from app.domain.owner import Owner
from app.domain.times import singapore_day, utc_text
from app.errors import AppError
from app.services import received_invitations, shops, team
from app.services.daily_limits import owner_key
from app.services.sessions import find_user, hash_session_id

type OpenShop = Callable[..., TestClient]
type Join = Callable[..., TestClient]

ORIGIN = "http://localhost:5173"
HELPER = "helper@example.test"
PAST = "2026-01-08T00:00:00Z"


def settings(environment: str = "production", **values: Any) -> Settings:
    defaults = {
        "google_client_id": CLIENT_ID,
        "google_client_secret": CLIENT_SECRET,
        "sender_address": "invoices@example.test",
        "welcome_sender_address": "welcome@example.test",
        "mailjet_api_key": API_KEY,
        "mailjet_secret_key": SECRET_KEY,
    }
    return Settings(environment=environment, app_origin=ORIGIN, **defaults | values)


@pytest.fixture(autouse=True)
def mail(
    app: FastAPI,
    mailjet: FakeMailjet,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> FakeMailjet:
    """Use the settings of production, but the cookie names that the test clients have."""
    monkeypatch.setattr(cookies, "cookie_name", lambda settings, name: name)
    use_settings(app, settings())
    return mailjet


@pytest.fixture
def boss(open_shop: OpenShop) -> TestClient:
    return open_shop(id="shop", shop_name="Kopi Corner")


@pytest.fixture
def person(app: FastAPI, db: Database) -> Join:
    """Save a person with no shop and return a client signed in as them."""

    def person(name: str = "helper", email: str | None = None, **values: Any) -> TestClient:
        save(
            db,
            user(id=name, google_sub=name, email=email or f"{name}@example.test"),
            session(
                **{"id_hash": hash_session_id(name), "user_id": name, "shop_id": None} | values
            ),
        )
        return TestClient(
            app,
            raise_server_exceptions=False,
            headers={"Origin": ORIGIN},
            cookies={"session": name},
        )

    return person


@pytest.fixture
def sign_in(app: FastAPI, google: FakeGoogle, mail: FakeMailjet) -> Callable[..., TestClient]:  # noqa: F811
    """Sign in with Google over HTTPS, with the settings of production."""

    def sign_in(email: str, sub: str = "google-sub-1") -> TestClient:
        use_settings(app, settings().model_copy(update={"app_origin": "https://pos.example.test"}))
        client = TestClient(
            app,
            base_url="https://pos.example.test",
            follow_redirects=False,
            headers={"Origin": "https://pos.example.test"},
        )
        google.claims |= {"email": email, "sub": sub}
        google.claims.pop("nonce", None)
        state = google.approve(client.get("/api/auth/google/login").headers["location"])
        answer = client.get("/api/auth/google/callback", params={"code": "code", "state": state})
        assert answer.headers["location"] == "https://pos.example.test/"
        return client

    return sign_in


def before_next_batch(db: Database, monkeypatch: pytest.MonkeyPatch, *others: Statement) -> None:
    """Let another request finish just before the next batch, after everything read so far."""
    batch = db.batch

    async def late_batch(statements: Any) -> Any:
        monkeypatch.setattr(db, "batch", batch)
        await batch(others)
        return await batch(statements)

    monkeypatch.setattr(db, "batch", late_batch)


def invite(client: TestClient, email: str = HELPER) -> Any:
    return client.post("/api/team/invitations", json={"email": email})


def accept(client: TestClient, invitation_id: str = "invitation") -> Any:
    return client.post(f"/api/me/invitations/{invitation_id}/accept")


def refused(response: Any) -> tuple[int, str]:
    return response.status_code, error_code(response)


def everything(db: Database) -> dict[str, list]:
    return {name: table(db, name) for name in (*TABLES, "invitations")}


def emails_today(db: Database) -> list[int]:
    return [row["count"] for row in table(db, "usage_counters", "key LIKE 'invitation-emails:%'")]


def email_key(db: Database) -> str:
    return asyncio.run(owner_key(db, "invitation-emails", "shop"))


def roles(db: Database, shop_id: str = "shop") -> dict[str, str]:
    return {row["user_id"]: row["role"] for row in table(db, "memberships", "shop_id = ?", shop_id)}


def test_the_owner_sees_members_and_invitations(
    boss: TestClient, open_shop: OpenShop, person: Join, db: Database
) -> None:
    open_shop(id="other")
    person()
    save(
        db,
        membership(shop_id="shop", user_id="helper", role="cashier", joined_at=PAST),
        invitation(shop_id="shop", email="late@example.test", expires_at=PAST),
        invitation(id="theirs", shop_id="other"),
    )

    assert boss.get("/api/team").json() == {
        "members": [
            {"user_id": "user-shop", "email": "shop@example.test", "role": "owner"}
            | {"joined_at": "2026-01-01T00:00:00Z"},
            {"user_id": "helper", "email": HELPER, "role": "cashier", "joined_at": PAST},
        ],
        "invitations": [
            {
                "id": "invitation",
                "email": "late@example.test",
                "sent_at": "2026-01-01T00:00:00Z",
                "expires_at": PAST,
            }
        ],
    }


def test_inviting_saves_the_invitation_and_sends_an_email(
    boss: TestClient, db: Database, mail: FakeMailjet
) -> None:
    response = invite(boss, " Helper@Example.test ")

    assert (response.status_code, response.json()) == (
        201,
        {"id": ANY, "email": HELPER, "sent_at": ANY, "expires_at": ANY, "email_sent": True},
    )
    saved = response.json()
    sent, expires = (datetime.fromisoformat(saved[name]) for name in ("sent_at", "expires_at"))
    assert expires - sent == timedelta(days=7)
    assert boss.get("/api/team").json()["invitations"] == [
        {name: saved[name] for name in ("id", "email", "sent_at", "expires_at")}
    ]
    [message] = mail.messages
    text, html = message.pop("TextPart"), message.pop("HTMLPart")
    assert message == {
        "From": {"Email": "welcome@example.test", "Name": "Simple POS"},
        "To": [{"Email": HELPER}],
        "Subject": "You're invited to a shop on Simple POS",
        "TrackClicks": "disabled",
        "TrackOpens": "disabled",
    }
    for part in (text, html):
        assert "Kopi Corner invited you to join as a cashier." in part
        assert f"sign in with Google as {HELPER}" in part
        assert ORIGIN in part
        assert saved["id"] not in part


def test_the_email_escapes_the_shop_name_and_shows_the_singapore_date() -> None:
    email = write_invitation_email(
        shop_name="<b>Kopi</b>\r\nBcc: x\u2028& Teh",
        address="o'neil@example.test",
        expires_at="2027-01-05T16:00:00Z",
        url=ORIGIN,
    )

    assert "<b>Kopi</b> Bcc: x & Teh invited you" in email.text
    assert "&lt;b&gt;Kopi&lt;/b&gt; Bcc: x &amp; Teh invited you" in email.html
    assert "<b>" not in email.html
    assert "expires on 6 Jan 2027." in email.text
    assert "Kopi" not in email.subject + email.sender_name


@pytest.mark.parametrize("status", [500, 200])
def test_a_failed_email_leaves_a_valid_invitation(
    boss: TestClient, person: Join, mail: FakeMailjet, caplog: Any, db: Database, status: int
) -> None:
    mail.status, mail.body = status, {"Messages": [{"Status": "error"}]}

    saved = invite(boss)

    assert (saved.status_code, saved.json()["email_sent"]) == (201, False)
    assert "Invitation email failed: " in caplog.text
    assert HELPER not in caplog.text
    assert emails_today(db) == [1]
    assert len(mail.requests) == 1
    assert accept(person(), saved.json()["id"]).status_code == 200


def test_staging_sends_only_to_allowed_addresses(
    app: FastAPI, boss: TestClient, mail: FakeMailjet
) -> None:
    use_settings(app, settings("staging", email_allowlist="allowed@example.test"))

    assert invite(boss).json()["email_sent"] is False
    assert mail.requests == []
    assert invite(boss, "Allowed@example.test").json()["email_sent"] is True
    [message] = mail.messages
    assert message["Subject"] == "[Staging] You're invited to a shop on Simple POS"


def test_local_never_calls_mailjet(
    app: FastAPI, boss: TestClient, mail: FakeMailjet, caplog: Any
) -> None:
    use_settings(app, settings("local"))

    assert invite(boss).status_code == 201
    assert mail.requests == []
    assert "An email was requested" in caplog.text


def test_an_address_is_invited_once_whatever_its_case(
    boss: TestClient, db: Database, mail: FakeMailjet
) -> None:
    invite(boss)
    before = everything(db)

    assert refused(invite(boss, "HELPER@example.test")) == (422, "VALIDATION")
    assert everything(db) == before
    assert len(mail.messages) == 1


def test_a_member_cannot_be_invited(boss: TestClient, person: Join, db: Database) -> None:
    person(email="Helper@Example.test")
    save(db, membership(shop_id="shop", user_id="helper", role="cashier"))
    before = everything(db)

    assert refused(invite(boss)) == (422, "VALIDATION")
    assert refused(invite(boss, "SHOP@example.test")) == (422, "VALIDATION")
    assert everything(db) == before


def test_inviting_does_not_say_whether_the_address_has_an_account(
    boss: TestClient, person: Join
) -> None:
    person()

    known, unknown = invite(boss), invite(boss, "nobody@example.test")

    assert known.status_code == unknown.status_code == 201
    assert known.json() | {"id": "", "email": ""} == unknown.json() | {"id": "", "email": ""} | {
        name: known.json()[name] for name in ("sent_at", "expires_at")
    }


def test_two_shops_can_invite_the_same_person(boss: TestClient, open_shop: OpenShop) -> None:
    assert invite(boss).status_code == 201
    assert invite(open_shop(id="other")).status_code == 201


def test_sending_again_renews_the_invitation(
    boss: TestClient, person: Join, db: Database, mail: FakeMailjet
) -> None:
    save(db, invitation(shop_id="shop", expires_at=PAST))
    helper = person()
    assert me(helper)["invitations"] == []

    sent = boss.post("/api/team/invitations/invitation/resend")

    assert (sent.status_code, sent.json()["email_sent"]) == (200, True)
    [saved] = table(db, "invitations")
    assert saved["created_at"] == "2026-01-01T00:00:00Z"
    assert saved["sent_at"] == sent.json()["sent_at"] > PAST
    assert saved["expires_at"] == sent.json()["expires_at"]
    assert [found["id"] for found in me(helper)["invitations"]] == ["invitation"]
    assert [message["To"] for message in mail.messages] == [[{"Email": HELPER}]]
    assert emails_today(db) == [1]


def test_a_shop_sends_20_invitation_emails_a_day(
    boss: TestClient, open_shop: OpenShop, db: Database, mail: FakeMailjet
) -> None:
    today = singapore_day(datetime.now(UTC))
    save(
        db,
        invitation(shop_id="shop"),
        usage(key=email_key(db), day=today, count=19, max_count=20),
    )
    assert boss.post("/api/team/invitations/invitation/resend").status_code == 200
    before = everything(db)

    assert refused(invite(boss, "new@example.test")) == (429, "LIMIT_REACHED")
    again = boss.post("/api/team/invitations/invitation/resend")

    assert refused(again) == (429, "LIMIT_REACHED")
    assert everything(db) == before
    assert len(mail.messages) == 1
    assert invite(open_shop(id="other")).status_code == 201


def fill(db: Database, *, members: int, invitations: int) -> None:
    for number in range(members):
        name = f"member-{number}"
        save(
            db,
            user(id=name, google_sub=name, email=f"{name}@example.test"),
            membership(shop_id="shop", user_id=name, role="cashier"),
        )
    for number in range(invitations):
        name = f"invited-{number}"
        save(db, invitation(id=name, shop_id="shop", email=f"{name}@example.test", expires_at=PAST))


def test_a_shop_has_at_most_20_members_and_invitations(
    boss: TestClient, open_shop: OpenShop, db: Database, mail: FakeMailjet
) -> None:
    fill(db, members=9, invitations=9)
    assert invite(boss, "last@example.test").status_code == 201

    assert refused(invite(boss)) == (429, "LIMIT_REACHED")

    assert len(table(db, "invitations")) == 10
    assert emails_today(db) == [1]
    assert len(mail.messages) == 1
    assert invite(open_shop(id="other")).status_code == 201
    assert boss.delete("/api/team/members/member-0").status_code == 204
    assert invite(boss).status_code == 201


def shop_owner() -> Owner:
    return Owner("shop", False, "Kopi Corner", False, 20)


def invite_together(db: Database, count: int) -> list[Any]:
    async def invite_all() -> list[Any]:
        calls = [
            team.invite(
                db, settings(), Mailjet(settings()), shop_owner(), f"new-{number}@example.test"
            )
            for number in range(count)
        ]
        return await asyncio.gather(*calls, return_exceptions=True)

    results = asyncio.run(invite_all())
    assert all(
        isinstance(result, tuple) or (isinstance(result, AppError) and result.status == 429)
        for result in results
    )
    return [result for result in results if isinstance(result, tuple)]


def test_the_daily_limit_holds_for_requests_that_arrive_together(
    boss: TestClient, db: Database, mail: FakeMailjet
) -> None:
    today = singapore_day(datetime.now(UTC))
    save(db, usage(key=email_key(db), day=today, count=18, max_count=20))

    assert len(invite_together(db, 5)) == 2
    assert len(table(db, "invitations")) == len(mail.messages) == 2


def test_the_team_limit_holds_for_requests_that_arrive_together(
    boss: TestClient, db: Database, mail: FakeMailjet
) -> None:
    fill(db, members=17, invitations=0)

    assert len(invite_together(db, 5)) == 2
    assert len(table(db, "invitations")) == len(mail.messages) == 2


def test_both_limits_hold_when_another_request_finishes_first(
    boss: TestClient, db: Database, monkeypatch: pytest.MonkeyPatch, mail: FakeMailjet
) -> None:
    fill(db, members=18, invitations=0)
    before_next_batch(db, monkeypatch, invitation(shop_id="shop", email="first@example.test"))
    assert refused(invite(boss)) == (429, "LIMIT_REACHED")

    save(db, Statement("DELETE FROM invitations"), Statement("DELETE FROM usage_counters"))
    today = singapore_day(datetime.now(UTC))
    full = usage(key=email_key(db), day=today, count=20, max_count=20)
    before_next_batch(db, monkeypatch, full)
    assert refused(invite(boss)) == (429, "LIMIT_REACHED")

    assert table(db, "invitations") == mail.messages == []


def test_cancelling_deletes_the_invitation(boss: TestClient, person: Join, db: Database) -> None:
    save(db, invitation(shop_id="shop"))

    cancelled = boss.delete("/api/team/invitations/invitation")

    assert (cancelled.status_code, cancelled.content) == (204, b"")
    assert table(db, "invitations") == []
    assert refused(accept(person())) == (404, "NOT_FOUND")
    assert refused(boss.delete("/api/team/invitations/invitation")) == (404, "NOT_FOUND")


def test_another_shops_team_is_not_found(
    boss: TestClient, open_shop: OpenShop, person: Join, db: Database, mail: FakeMailjet
) -> None:
    open_shop(id="other")
    person()
    save(
        db,
        membership(shop_id="other", user_id="helper", role="cashier"),
        invitation(shop_id="other", email="new@example.test"),
    )
    before = table(db, "memberships"), table(db, "invitations")

    for method, path in [
        ("POST", "invitations/missing/resend"),
        ("POST", "invitations/invitation/resend"),
        ("DELETE", "invitations/invitation"),
        ("DELETE", "members/helper"),
        ("DELETE", "members/user-other"),
        ("DELETE", "members/missing"),
    ]:
        assert refused(boss.request(method, f"/api/team/{path}")) == (404, "NOT_FOUND"), path

    assert (table(db, "memberships"), table(db, "invitations")) == before
    assert emails_today(db) == mail.messages == []


def test_a_removed_cashier_loses_access_on_the_next_request_in_every_browser(
    boss: TestClient, person: Join, app: FastAPI, db: Database
) -> None:
    helper = person(shop_id="shop")
    phone = TestClient(app, cookies={"session": "phone"})
    save(
        db,
        membership(shop_id="shop", user_id="helper", role="cashier"),
        session(id_hash=hash_session_id("phone"), user_id="helper", shop_id="shop"),
    )
    assert helper.get("/api/items").status_code == phone.get("/api/items").status_code == 200

    assert boss.delete("/api/team/members/helper").status_code == 204

    for browser in (helper, phone):
        assert refused(browser.get("/api/items")) == (403, "NO_SHOP")
        assert (me(browser)["shop"], me(browser)["shops"]) == (None, [])
    assert boss.get("/api/items").status_code == 200


def test_the_owner_cannot_be_removed_or_leave(boss: TestClient, db: Database) -> None:
    assert refused(boss.delete("/api/team/members/user-shop")) == (404, "NOT_FOUND")
    assert refused(boss.delete("/api/me/shops/shop")) == (404, "NOT_FOUND")
    assert roles(db) == {"user-shop": "owner"}


def test_me_lists_open_invitations_for_the_address(
    boss: TestClient, open_shop: OpenShop, person: Join, db: Database
) -> None:
    open_shop(id="other", shop_name="Teh House")
    save(
        db,
        invitation(id="open", shop_id="shop"),
        invitation(id="expired", shop_id="other", expires_at=PAST),
        invitation(id="for-another", shop_id="other", email="another@example.test"),
    )

    helper = person(email="Helper@Example.TEST")

    assert me(helper) == {
        "email": "Helper@Example.TEST",
        "shop": None,
        "shops": [],
        "invitations": [
            {"id": "open", "shop_name": "Kopi Corner", "expires_at": "2099-01-01T00:00:00Z"}
        ],
    }
    assert me(boss)["invitations"] == []


def test_accepting_joins_as_a_cashier_and_opens_the_shop(
    boss: TestClient, person: Join, db: Database
) -> None:
    save(db, invitation(shop_id="shop"))
    helper = person(email="HELPER@example.test")
    save(db, session(id_hash="phone", user_id="helper", shop_id=None))

    joined = accept(helper)

    assert joined.status_code == 200
    assert joined.json() == me(helper)
    assert (joined.json()["shop"]["id"], joined.json()["shop"]["role"]) == ("shop", "cashier")
    assert joined.json()["invitations"] == []
    assert roles(db) == {"user-shop": "owner", "helper": "cashier"}
    assert table(db, "invitations") == []
    assert helper.get("/api/items").status_code == 200
    assert refused(helper.get("/api/team")) == (403, "OWNER_ONLY")
    [phone] = table(db, "member_sessions", "id_hash = 'phone'")
    assert phone["shop_id"] is None
    assert len(boss.get("/api/team").json()["members"]) == 2


@pytest.mark.parametrize(
    "values",
    [{"email": "another@example.test"}, {"expires_at": PAST}, {"id": "different"}],
    ids=["another person's", "expired", "missing"],
)
def test_an_invitation_that_is_not_open_for_the_person_cannot_be_accepted(
    boss: TestClient, person: Join, db: Database, values: dict[str, str]
) -> None:
    save(db, invitation(shop_id="shop", **values))
    helper = person()
    before = everything(db)

    assert refused(accept(helper)) == (404, "NOT_FOUND")
    assert everything(db) == before


def test_an_expired_invitation_leaves_an_existing_members_session_alone(
    boss: TestClient, person: Join, db: Database
) -> None:
    helper = person()
    save(
        db,
        membership(shop_id="shop", user_id="helper", role="cashier"),
        invitation(shop_id="shop", expires_at=PAST),
    )
    before = everything(db)

    assert refused(accept(helper)) == (404, "NOT_FOUND")
    assert everything(db) == before


def test_accepting_while_the_owner_cancels_does_nothing(
    boss: TestClient, person: Join, db: Database, monkeypatch: pytest.MonkeyPatch
) -> None:
    save(db, invitation(shop_id="shop"))
    helper = person()
    before_next_batch(db, monkeypatch, Statement("DELETE FROM invitations"))

    assert refused(accept(helper)) == (404, "NOT_FOUND")
    assert roles(db) == {"user-shop": "owner"}
    assert me(helper)["shop"] is None


def test_cancelling_after_the_person_accepted_keeps_the_member(
    boss: TestClient, person: Join, db: Database
) -> None:
    save(db, invitation(shop_id="shop"))
    accept(person())

    assert refused(boss.delete("/api/team/invitations/invitation")) == (404, "NOT_FOUND")
    assert roles(db)["helper"] == "cashier"


def test_accepting_twice_together_joins_once(boss: TestClient, person: Join, db: Database) -> None:
    save(db, invitation(shop_id="shop"))
    helper = person()

    async def accept_twice() -> list[Any]:
        found = await find_user(db, "helper")
        calls = [received_invitations.accept(db, found, "helper", "invitation") for _ in range(2)]
        return await asyncio.gather(*calls, return_exceptions=True)

    first, second = asyncio.run(accept_twice())

    assert first is None
    assert (second.status, second.code) == (404, "NOT_FOUND")
    assert roles(db) == {"user-shop": "owner", "helper": "cashier"}
    assert me(helper)["shop"]["id"] == "shop"


def test_an_owner_who_accepts_their_own_shops_invitation_stays_the_owner(
    boss: TestClient, db: Database
) -> None:
    save(db, invitation(shop_id="shop", email="shop@example.test"))

    assert accept(boss).json()["shop"]["role"] == "owner"
    assert table(db, "invitations") == []


def test_declining_deletes_only_the_persons_own_invitation(
    boss: TestClient, person: Join, db: Database
) -> None:
    save(
        db,
        invitation(shop_id="shop"),
        invitation(id="theirs", shop_id="shop", email="another@example.test"),
    )
    helper = person(email="Helper@example.test")

    declined = helper.post("/api/me/invitations/invitation/decline")

    assert (declined.status_code, declined.json()["invitations"]) == (200, [])
    again = helper.post("/api/me/invitations/invitation/decline")
    theirs = helper.post("/api/me/invitations/theirs/decline")
    assert refused(again) == refused(theirs) == (404, "NOT_FOUND")
    assert [row["id"] for row in table(db, "invitations")] == ["theirs"]
    assert roles(db) == {"user-shop": "owner"}


def test_switching_changes_the_shop_of_this_session(
    boss: TestClient, open_shop: OpenShop, db: Database
) -> None:
    other = open_shop(id="other")
    save(
        db,
        membership(shop_id="shop", user_id="user-other", role="cashier"),
        session(id_hash="phone", user_id="user-other", shop_id="other"),
    )
    other.post("/api/items", json={"name": "Teh", "price_cents": 150})

    switched = other.put("/api/me/shop", json={"shop_id": "shop"})

    assert (switched.status_code, switched.json()) == (200, me(other))
    assert (me(other)["shop"]["id"], me(other)["shop"]["role"]) == ("shop", "cashier")
    assert other.get("/api/items").json() == []
    [phone] = table(db, "member_sessions", "id_hash = 'phone'")
    assert phone["shop_id"] == "other"
    assert other.put("/api/me/shop", json={"shop_id": "other"}).json()["shop"]["role"] == "owner"
    assert [item["name"] for item in other.get("/api/items").json()] == ["Teh"]


@pytest.mark.parametrize("shop_id", ["other", "missing"])
def test_only_a_member_can_switch_to_a_shop(
    boss: TestClient, open_shop: OpenShop, shop_id: str
) -> None:
    open_shop(id="other")

    assert refused(boss.put("/api/me/shop", json={"shop_id": shop_id})) == (404, "NOT_FOUND")
    assert me(boss)["shop"]["id"] == "shop"


def test_a_cashier_leaves_only_the_named_shop(
    boss: TestClient, open_shop: OpenShop, person: Join, db: Database
) -> None:
    open_shop(id="other")
    helper = person(shop_id="shop")
    person("colleague")
    save(
        db,
        membership(shop_id="shop", user_id="helper", role="cashier"),
        membership(shop_id="shop", user_id="colleague", role="cashier"),
        membership(shop_id="other", user_id="helper", role="cashier"),
    )

    left = helper.delete("/api/me/shops/shop")

    assert (left.status_code, left.json()["shop"]) == (200, None)
    assert [shop["id"] for shop in left.json()["shops"]] == ["other"]
    assert refused(helper.get("/api/items")) == (403, "NO_SHOP")
    assert refused(helper.delete("/api/me/shops/shop")) == (404, "NOT_FOUND")
    assert roles(db) == {"user-shop": "owner", "colleague": "cashier"}


def test_a_person_without_a_shop_creates_their_own(
    person: Join, db: Database, mail: FakeMailjet
) -> None:
    helper = person()

    created = helper.post("/api/me/shops")

    assert (created.status_code, created.json()) == (201, me(helper))
    assert (created.json()["shop"]["shop_name"], created.json()["shop"]["role"]) == (
        HELPER,
        "owner",
    )
    [shop] = table(db, "owners")
    assert (shop["google_sub"], shop["email"], shop["legal_accepted_at"]) == (
        "helper",
        HELPER,
        "2026-01-01T00:00:00Z",
    )
    [member] = table(db, "memberships")
    assert member["joined_at"] == shop["created_at"]
    assert [message["Subject"] for message in mail.messages] == ["Welcome to Simple POS"]
    assert helper.get("/api/settings").status_code == 200


def test_a_person_has_one_shop_of_their_own(
    boss: TestClient, person: Join, db: Database, mail: FakeMailjet
) -> None:
    assert refused(boss.post("/api/me/shops")) == (422, "VALIDATION")
    person()

    async def create_twice() -> list[Any]:
        found = await find_user(db, "helper")
        calls = [
            shops.create_own(db, settings(), Mailjet(settings()), found, "helper") for _ in range(2)
        ]
        return await asyncio.gather(*calls, return_exceptions=True)

    first, second = asyncio.run(create_twice())

    assert first is None
    assert (second.status, second.code) == (422, "VALIDATION")
    assert len(table(db, "owners")) == 2
    assert len(mail.messages) == 1


def test_a_cashier_elsewhere_can_create_their_own_shop(
    boss: TestClient, person: Join, db: Database
) -> None:
    helper = person(shop_id="shop")
    save(db, membership(shop_id="shop", user_id="helper", role="cashier"))

    created = helper.post("/api/me/shops").json()

    assert created["shop"]["role"] == "owner"
    assert [shop["role"] for shop in created["shops"]] == ["owner", "cashier"]


def test_a_new_person_with_an_invitation_gets_no_shop_and_no_welcome(
    sign_in: Callable[..., TestClient], boss: TestClient, db: Database, mail: FakeMailjet
) -> None:
    save(db, invitation(shop_id="shop"))

    helper = sign_in("Helper@Example.test")

    assert (me(helper)["shop"], me(helper)["shops"]) == (None, [])
    [waiting] = me(helper)["invitations"]
    assert mail.messages == []
    assert [shop["id"] for shop in table(db, "owners")] == ["shop"]

    assert accept(helper, waiting["id"]).status_code == 200
    assert me(sign_in("Helper@Example.test"))["shop"]["id"] == "shop"
    assert mail.messages == []


def test_a_person_who_declined_does_not_get_a_shop_until_they_create_one(
    sign_in: Callable[..., TestClient], boss: TestClient, db: Database, mail: FakeMailjet
) -> None:
    save(db, invitation(shop_id="shop"))
    sign_in(HELPER).post("/api/me/invitations/invitation/decline")

    helper = sign_in(HELPER)

    assert (me(helper)["shop"], mail.messages) == (None, [])
    assert helper.post("/api/me/shops").status_code == 201
    assert len(mail.messages) == 1


def test_a_removed_cashier_does_not_get_a_shop_at_sign_in(
    sign_in: Callable[..., TestClient], boss: TestClient, db: Database
) -> None:
    save(db, invitation(shop_id="shop"))
    accept(sign_in(HELPER))
    [helper] = table(db, "users", "email = ?", HELPER)
    boss.headers["Origin"] = "https://pos.example.test"
    assert boss.delete(f"/api/team/members/{helper['id']}").status_code == 204

    assert me(sign_in(HELPER))["shop"] is None
    assert len(table(db, "owners")) == 1


@pytest.mark.parametrize(
    "values", [{"expires_at": PAST}, {"email": "another@example.test"}], ids=["expired", "another"]
)
def test_other_invitations_do_not_stop_a_new_person_getting_a_shop(
    sign_in: Callable[..., TestClient],
    boss: TestClient,
    db: Database,
    mail: FakeMailjet,
    values: dict[str, str],
) -> None:
    save(db, invitation(shop_id="shop", **values))

    assert me(sign_in(HELPER))["shop"]["role"] == "owner"
    assert len(mail.messages) == 1


def test_an_owner_from_before_memberships_keeps_the_shop_despite_an_invitation(
    sign_in: Callable[..., TestClient], boss: TestClient, db: Database, mail: FakeMailjet
) -> None:
    save(
        db,
        owner(id="old", google_sub="google-sub-1", shop_name="Old Kopi"),
        invitation(shop_id="shop"),
    )

    client = sign_in(HELPER)

    assert (me(client)["shop"]["id"], me(client)["shop"]["role"]) == ("old", "owner")
    assert len(me(client)["invitations"]) == 1
    [shop] = table(db, "owners", "id = 'old'")
    assert (shop["email"], shop["shop_name"]) == (HELPER, "Old Kopi")
    assert mail.messages == []


def test_the_demo_shop_shows_a_sample_team(open_shop: OpenShop, db: Database) -> None:
    demo = open_shop(id="demo", is_demo=1, google_sub=None)

    shown = demo.get("/api/team").json()

    assert [member["role"] for member in shown["members"]] == ["owner", "cashier", "cashier"]
    [sample] = shown["invitations"]
    assert sample["sent_at"] < utc_text(datetime.now(UTC)) < sample["expires_at"]
    assert me(demo)["invitations"] == []
    assert table(db, "invitations") == table(db, "memberships") == table(db, "users") == []


def test_the_demo_team_cannot_change(open_shop: OpenShop, db: Database, mail: FakeMailjet) -> None:
    demo = open_shop(id="demo", is_demo=1, google_sub=None)
    before = everything(db)

    for method, path, body in [
        ("POST", "team/invitations", {"email": HELPER}),
        ("POST", "team/invitations/demo-invitation/resend", None),
        ("DELETE", "team/invitations/demo-invitation", None),
        ("DELETE", "team/members/demo-cashier-1", None),
        ("POST", "me/invitations/demo-invitation/accept", None),
        ("POST", "me/invitations/demo-invitation/decline", None),
        ("PUT", "me/shop", {"shop_id": "demo"}),
        ("POST", "me/shops", None),
        ("DELETE", "me/shops/demo", None),
    ]:
        assert refused(demo.request(method, f"/api/{path}", json=body)) == (403, "DEMO_LOCKED"), (
            path
        )

    assert everything(db) == before
    assert mail.requests == []


def test_deleting_an_account_deletes_the_shops_invitations(boss: TestClient, db: Database) -> None:
    save(db, invitation(shop_id="shop"))

    assert boss.request("DELETE", "/api/me", json={"confirm": "DELETE"}).status_code == 204
    assert table(db, "invitations") == []
