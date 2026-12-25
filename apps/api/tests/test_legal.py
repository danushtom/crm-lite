"""The terms: what they say, who may read them, and how agreeing is recorded."""

from __future__ import annotations

import re

import pytest

from app.core.config import API_V1_PREFIX as V1
from app.core.config import Settings, settings
from app.services import legal
from tests.conftest import FakeResult

OPERATOR = {
    "LEGAL_NAME": "Example Tools Ltd",
    "LEGAL_ADDRESS": "1 Quay Street, Porttown",
    "LEGAL_EMAIL": "hello@example.com",
    "LEGAL_COUNTRY": "Portland",
    "LEGAL_VERSION": "2026-12-25",
}
EVERYTHING = {
    "AI_ENABLED": True,
    "OPENAI_API_KEY": "k",
    "EXA_API_KEY": "k",
    "GOOGLE_CLIENT_ID": "g",
    "SENTRY_DSN": "d",
    "DODO_PAYMENTS_API_KEY": "d",
    "DODO_PAYMENTS_WEBHOOK_SECRET": "s",
    "VOICE_PLATFORM_API_KEY": "v",
    "TWILIO_ACCOUNT_SID": "t",
    "LEGAL_HELPERS": "Example Hosting (servers, Germany); ",
}


def config(**values) -> Settings:
    return Settings(_env_file=None, **values)


@pytest.fixture
def published(monkeypatch):
    texts = legal.render(config(**OPERATOR))
    monkeypatch.setattr(legal, "current", lambda: texts)
    for name in ("name", "address", "email", "country"):
        monkeypatch.setattr(settings, f"legal_{name}", OPERATOR[f"LEGAL_{name.upper()}"])
    return texts


@pytest.fixture
def someone(fake_db, test_user):
    role = {"id": "r", "name": "Agent", "grants_full_access": False, "role_permissions": []}
    fake_db.responses["GET users"] = FakeResult(
        [{"id": test_user.sub, "role_id": "r", "is_active": True, "roles": role, "organization_id": "org-1"}]
    )


@pytest.mark.parametrize("extra", [{}, EVERYTHING])
def test_every_blank_is_filled_in(extra):
    texts = legal.render(config(**OPERATOR, **extra))
    for text in (texts.terms, texts.privacy, texts.processing):
        assert "Example Tools Ltd" in text
        assert "{{" not in text and "}}" not in text
        # A table that lost its header or a row out of place would show as plain text.
        assert not re.search(r"\n\|[^\n]*\|\n\n\|", text)


def test_the_texts_only_name_what_is_switched_on():
    bare = legal.render(config(**OPERATOR))
    full = legal.render(config(**OPERATOR, **EVERYTHING))
    for company in ("OpenAI", "Exa (", "Vapi", "Twilio", "Google", "Dodo", "Sentry", "Example Hosting"):
        assert company not in bare.processing, company
        assert company in full.processing, company
    assert "Supabase" in bare.processing
    assert "OpenAI" not in bare.privacy and "OpenAI" in full.privacy


def test_half_of_the_details_publish_nothing():
    assert legal.render(config(**{**OPERATOR, "LEGAL_ADDRESS": "  "})) is None


def test_production_without_terms_is_reported(monkeypatch):
    problems = config(ENVIRONMENT="production").production_problems()
    assert any("LEGAL_NAME" in p for p in problems)
    assert not any(
        "LEGAL_NAME" in p for p in config(ENVIRONMENT="production", **OPERATOR).production_problems()
    )


def test_an_operators_own_text_is_used(tmp_path):
    (tmp_path / "terms.md").write_text("Our own terms, {{name}}.", encoding="utf-8")
    texts = legal.render(config(**OPERATOR, LEGAL_DIR=str(tmp_path)))
    assert texts.terms == "Our own terms, Example Tools Ltd."
    assert "Who is responsible" in texts.privacy


def test_anyone_can_read_the_terms(client, published):
    body = client.get(f"{V1}/legal").json()
    assert body["published"] and body["signup_open"]
    assert body["version"] == "2026-12-25"
    assert body["name"] == "Example Tools Ltd"
    assert "## 4. AI phone calls" in body["terms"]


@pytest.mark.parametrize(("environment", "is_open"), [("production", False), ("development", True)])
def test_signing_up_needs_terms_in_production(client, monkeypatch, environment, is_open):
    monkeypatch.setattr(legal, "current", lambda: None)
    monkeypatch.setattr(settings, "environment", environment)
    body = client.get(f"{V1}/legal").json()
    assert body["published"] is False
    assert body["signup_open"] is is_open


def test_someone_who_has_not_agreed_is_asked(authed_client, fake_db, published, someone):
    assert authed_client.get(f"{V1}/legal/status").json() == {
        "must_agree": True,
        "version": "2026-12-25",
        "changed": False,
    }
    fake_db.responses["GET legal_acceptances"] = FakeResult([{"id": "a-1"}])
    assert authed_client.get(f"{V1}/legal/status").json()["must_agree"] is False


def test_nobody_is_asked_while_there_are_no_terms(authed_client, monkeypatch, someone):
    monkeypatch.setattr(legal, "current", lambda: None)
    assert authed_client.get(f"{V1}/legal/status").json()["must_agree"] is False


def test_agreeing_stores_the_exact_text(authed_client, fake_db, published, someone, test_user):
    response = authed_client.post(f"{V1}/legal/agree", json={"version": "2026-12-25"})

    assert response.status_code == 204, response.text
    text = next(c for c in fake_db.calls if c[1] == "/legal_texts")[2]["json_body"]
    yes = next(c for c in fake_db.calls if c[1] == "/legal_acceptances")[2]["json_body"]
    assert text["id"] == yes["text_id"] == published.id
    assert text["terms"] == published.terms
    assert (yes["user_id"], yes["organization_id"]) == (test_user.sub, "org-1")


def test_agreeing_to_an_old_version_is_refused(authed_client, fake_db, published, someone):
    response = authed_client.post(f"{V1}/legal/agree", json={"version": "2020-01-01"})

    assert response.status_code == 409
    assert response.json()["code"] == "terms_changed"
    assert not [c for c in fake_db.calls if c[1] == "/legal_acceptances" and c[0] == "POST"]
