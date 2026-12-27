"""Leaving, taking data along, and the rules an admin sets for calls.

What happens to the rows is decided in the database and tested there
(``supabase/tests/legal_safety.mjs``). This is about who may set it off, and in which order.
"""

from __future__ import annotations

import csv
import io
import json
import zipfile

import pytest

from app.core.config import API_V1_PREFIX as V1
from app.core.config import settings
from app.core.rate_limit import limiter
from app.services import exports
from tests.conftest import FakeResult
from tests.test_auth_endpoints import FakeResponse

EMAIL = "agent@example.com"


@pytest.fixture(autouse=True)
def _fresh_limits():
    """Deleting is limited to a few tries a minute, and these tests are all the same caller."""
    limiter.reset()


class FakeHttp:
    """Answers by the last part of the address, and remembers the order of what was asked."""

    def __init__(self, **answers):
        self.answers = answers
        self.calls: list[tuple[str, str, dict]] = []

    async def request(self, method, url, **kwargs):
        self.calls.append((method, url, kwargs))
        for part, answer in self.answers.items():
            if part in url:
                return answer
        return FakeResponse(200, {})

    async def post(self, url, **kwargs):
        return await self.request("POST", url, **kwargs)

    async def get(self, url, **kwargs):
        return await self.request("GET", url, **kwargs)

    def asked(self, part):
        return [c for c in self.calls if part in c[1]]


@pytest.fixture
def http(monkeypatch):
    fake = FakeHttp(token=FakeResponse(200, {"access_token": "extra"}))
    for module in ("accounts", "billing", "storage"):
        monkeypatch.setattr(f"app.services.{module}.get_http_client", lambda: fake)
    monkeypatch.setattr(settings, "supabase_service_role_key", "service")
    monkeypatch.setattr(settings, "supabase_url", "https://db.example.com")
    return fake


def person(user_id, *, admin, name="Someone"):
    role = {"id": "r", "name": "Admin" if admin else "Agent", "grants_full_access": admin, "role_permissions": []}
    return {
        "id": user_id,
        "email": EMAIL,
        "full_name": name,
        "role_id": "r",
        "roles": role,
        "is_active": True,
        "organization_id": "org-1",
        "organizations": {"name": "Acme Inc"},
        "google_refresh_token": "google-secret",
        "wants_daily_brief": True,
    }


@pytest.fixture
def team(fake_db, test_user):
    """The caller comes first: that row is also what the profile lookup reads."""

    def _team(*others, admin=False):
        me = person(test_user.sub, admin=admin, name="Me")
        fake_db.responses["GET users"] = FakeResult([me, *others])
        return me

    return _team


GOODBYE = {"email": EMAIL, "password": "right"}


# --- Deleting an account ---------------------------------------------------------------------


def test_an_account_is_deleted_through_the_sign_in(authed_client, http, team, test_user):
    team(person("boss", admin=True, name="Boss"))

    assert authed_client.get(f"{V1}/auth/me/departure").json() == {
        "alone": False,
        "last_admin": False,
        "heir_name": "Boss",
    }
    response = authed_client.post(f"{V1}/auth/me/delete", json=GOODBYE)

    assert response.status_code == 204, response.text
    deleted = http.asked("/admin/users/")
    assert [(m, u.rsplit("/", 1)[-1]) for m, u, _ in deleted] == [("DELETE", test_user.sub)]
    assert deleted[0][2]["headers"]["apikey"] == "service"
    # The password check does not leave a session behind, and Google hears about it.
    assert http.asked("/logout") and http.asked("oauth2.googleapis.com/revoke")


@pytest.mark.parametrize(
    ("body", "code"),
    [
        ({**GOODBYE, "email": "other@example.com"}, "wrong_email"),
        ({**GOODBYE, "password": "wrong"}, "wrong_password"),
    ],
)
def test_it_takes_the_right_address_and_password(authed_client, http, team, body, code):
    team(person("boss", admin=True))
    http.answers["token"] = FakeResponse(400, {"error": "invalid_grant"})

    response = authed_client.post(f"{V1}/auth/me/delete", json=body)

    assert response.json()["code"] == code
    assert not http.asked("/admin/users/")


@pytest.mark.parametrize(
    ("others", "code"),
    [([], "only_person"), ([person("bob", admin=False)], "last_admin")],
)
def test_nobody_leaves_a_workspace_without_an_admin(authed_client, http, team, others, code):
    team(*others, admin=True)

    response = authed_client.post(f"{V1}/auth/me/delete", json=GOODBYE)

    assert (response.status_code, response.json()["code"]) == (409, code)
    assert not http.asked("/admin/users/")


def test_a_failure_is_not_reported_as_done(authed_client, http, team):
    team(person("boss", admin=True))
    http.answers["/admin/users/"] = FakeResponse(500, {"msg": "Database error deleting user"})

    assert authed_client.post(f"{V1}/auth/me/delete", json=GOODBYE).status_code == 502


# --- Deleting a workspace --------------------------------------------------------------------

CLOSE = {"name": "acme inc", "password": "right"}


def test_a_workspace_stops_paying_before_it_is_closed(authed_client, fake_db, http, team, monkeypatch):
    team(admin=True)
    monkeypatch.setattr(settings, "dodo_payments_api_key", "k")
    monkeypatch.setattr(settings, "dodo_webhook_secret", "s")
    fake_db.responses["GET organization_subscriptions"] = FakeResult(
        {"dodo_subscription_id": "sub-1", "status": "active"}
    )

    response = authed_client.post(f"{V1}/organizations/me/delete", json=CLOSE)

    assert (response.status_code, response.json()) == (202, {"accepted": True})
    method, url, kwargs = http.asked("/subscriptions/")[0]
    assert (method, url.rsplit("/", 1)[-1]) == ("PATCH", "sub-1")
    assert kwargs["json"]["status"] == "cancelled"
    closed = [c for c in fake_db.calls if c[1] == "rpc/close_organization"]
    assert closed[0][2]["payload"] == {"p_org": "org-1"}


def test_a_workspace_that_goes_on_paying_is_not_closed(authed_client, fake_db, http, team, monkeypatch):
    """Nobody could sign in afterwards to stop the payments."""
    team(admin=True)
    monkeypatch.setattr(settings, "dodo_payments_api_key", "k")
    monkeypatch.setattr(settings, "dodo_webhook_secret", "s")
    http.answers["/subscriptions/"] = FakeResponse(500, {})
    fake_db.responses["GET organization_subscriptions"] = FakeResult(
        {"dodo_subscription_id": "sub-1", "status": "active"}
    )

    assert authed_client.post(f"{V1}/organizations/me/delete", json=CLOSE).status_code == 502
    assert not [c for c in fake_db.calls if c[1] == "rpc/close_organization"]


@pytest.mark.parametrize(
    ("admin", "body", "status"),
    [(False, CLOSE, 403), (True, {**CLOSE, "name": "Other"}, 422), (True, {"name": "Acme Inc"}, 422)],
)
def test_only_an_admin_who_means_it_closes_a_workspace(
    authed_client, fake_db, http, team, admin, body, status
):
    team(admin=admin)

    assert authed_client.post(f"{V1}/organizations/me/delete", json=body).status_code == status
    assert not [c for c in fake_db.calls if c[1] == "rpc/close_organization"]


# --- Copies ----------------------------------------------------------------------------------


def unzip(response) -> dict[str, str]:
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "application/zip"
    archive = zipfile.ZipFile(io.BytesIO(response.content))
    assert archive.testzip() is None
    return {name: archive.read(name).decode("utf-8-sig") for name in archive.namelist()}


def test_a_copy_of_ones_own_data(authed_client, fake_db, http, team, test_user):
    team()
    fake_db.responses["GET tasks"] = FakeResult(
        [{"id": "t-1", "title": '=HYPERLINK("http://evil")', "notes": "-5", "organization_id": "org-1"}]
    )

    files = unzip(authed_client.get(f"{V1}/auth/me/export"))

    account = json.loads(files["account.json"])
    assert (account["email"], account["workspace"]) == (EMAIL, "Acme Inc")
    assert "google-secret" not in "".join(files.values())
    rows = list(csv.DictReader(io.StringIO(files["tasks.csv"])))
    # Not a formula any more, while a number still is one.
    assert rows == [{"id": "t-1", "title": '\'=HYPERLINK("http://evil")', "notes": "-5"}]
    for table, column in (("tasks", "owner_id"), ("activities", "performed_by"), ("calls", "initiated_by")):
        asked = next(c for c in fake_db.calls if c[0] == "GET" and c[1] == table)
        assert asked[2]["params"][column] == f"eq.{test_user.sub}"


def test_a_copy_of_the_workspace_has_its_files(authed_client, fake_db, http, team):
    team(admin=True)
    http.answers["/object/proposals/opp/ab12_offer.pdf"] = FakeResponse(200, {"the": "file"})
    http.answers["/object/proposals/opp/lost.pdf"] = FakeResponse(404)
    fake_db.responses["GET proposals"] = FakeResult(
        [
            {"id": "11111111-a", "file_url": "opp/ab12_offer.pdf"},
            {"id": "22222222-b", "file_url": "opp/lost.pdf"},
        ]
    )

    files = unzip(authed_client.get(f"{V1}/organizations/me/export"))

    assert files["files/11111111 offer.pdf"] == '{"the": "file"}'
    assert "opp/lost.pdf" in files["read me.txt"]
    assert set(files) >= {f"{name}.csv" for name in exports.WORKSPACE_TABLES}
    assert "google-secret" not in "".join(files.values())


def test_only_an_admin_takes_the_workspace_along(authed_client, http, team):
    team()
    assert authed_client.get(f"{V1}/organizations/me/export").status_code == 403


# --- Rules for calls, and emails -------------------------------------------------------------

RULES = {"ai_call_hours_start": 9, "ai_call_hours_end": 20, "call_retention_days": None}


def test_an_admin_sets_hours_and_retention_for_their_own_workspace(authed_client, fake_db, team):
    team(admin=True)
    fake_db.responses["PATCH organizations"] = FakeResult({**RULES, "call_retention_days": 90})

    response = authed_client.patch(
        f"{V1}/organizations/me/call-rules",
        json={"hours_start": 10, "hours_end": 18, "retention_days": 90},
    )

    assert response.json()["retention_days"] == 90, response.text
    sent = next(c for c in fake_db.calls if c[0] == "PATCH" and c[1] == "organizations")[2]
    assert sent["params"]["id"] == "eq.org-1"
    assert sent["payload"] == {
        "ai_call_hours_start": 10,
        "ai_call_hours_end": 18,
        "call_retention_days": 90,
    }


@pytest.mark.parametrize(
    "body",
    [
        {"hours_start": 7, "hours_end": 18},
        {"hours_start": 9, "hours_end": 22},
        {"hours_start": 15, "hours_end": 12},
        {"hours_start": 10},
        {"retention_days": 1},
    ],
)
def test_rules_cannot_be_loosened_beyond_the_law(authed_client, fake_db, team, body):
    team(admin=True)
    assert authed_client.patch(f"{V1}/organizations/me/call-rules", json=body).status_code == 422
    assert not [c for c in fake_db.calls if c[0] == "PATCH"]


def test_others_can_read_the_rules_but_not_change_them(authed_client, fake_db, team):
    team()
    fake_db.responses["GET organizations"] = FakeResult(RULES)
    assert authed_client.get(f"{V1}/organizations/me/call-rules").json() == {
        "hours_start": 9,
        "hours_end": 20,
        "retention_days": None,
        "calls_in_limit": None,
        "calls_out_limit": None,
    }
    body = {"retention_days": 30}
    assert authed_client.patch(f"{V1}/organizations/me/call-rules", json=body).status_code == 403


def test_the_daily_email_can_be_turned_off(authed_client, fake_db, team, test_user):
    me = team()
    fake_db.responses["PATCH users"] = FakeResult({**me, "wants_daily_brief": False})

    response = authed_client.patch(f"{V1}/auth/me/preferences", json={"wants_daily_brief": False})

    assert response.json() == {"wants_daily_brief": False}
    sent = next(c for c in fake_db.calls if c[0] == "PATCH" and c[1] == "users")[2]
    assert sent["params"] == {"id": f"eq.{test_user.sub}"}


# --- Consent ---------------------------------------------------------------------------------


def test_consent_is_only_recorded_with_how_it_was_given(authed_client, fake_db, team):
    team()
    fake_db.responses["PATCH contacts"] = FakeResult(
        {"id": "c-1", "company_id": "co-1", "full_name": "Cy", "ai_call_consent": True, "version": 2}
    )
    url = f"{V1}/contacts/c-1"

    refused = authed_client.patch(url, json={"ai_call_consent": True}, headers={"If-Match": '"1"'})
    assert (refused.status_code, refused.json()["code"]) == (422, "consent_source_missing")

    body = {
        "ai_call_consent": True,
        "ai_call_consent_source": "written",
        "ai_call_consent_note": "Email of 3 December",
        "timezone": "Asia/Kolkata",
    }
    assert authed_client.patch(url, json=body, headers={"If-Match": '"1"'}).status_code == 200
    sent = next(c for c in fake_db.calls if c[0] == "PATCH" and c[1] == "contacts")[2]["payload"]
    assert sent["ai_call_consent_source"] == "written"
    assert sent["ai_call_consent_at"]

    assert authed_client.patch(url, json={"timezone": "Mars/Base"}).status_code == 422
