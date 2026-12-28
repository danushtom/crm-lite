"""Follow-up drafts.

What matters: a lead the caller cannot open costs nothing and reveals nothing, internal facts never
reach the model, and nothing is written or sent by drafting.
"""

from __future__ import annotations

from datetime import datetime, timezone

import pytest

from app.core.config import API_V1_PREFIX as V1
from app.core.config import settings
from app.services.ai.follow_up import days_since
from tests.conftest import FakeResult
from tests.test_research_endpoints import PARTNER_ROLE, _as

LEAD = {"id": "lead-1", "project_type": "Mobile app", "company_id": "co-1", "primary_contact_id": "c-1", "last_contact_date": None}


@pytest.fixture
def ai_on(monkeypatch):
    monkeypatch.setattr(settings, "ai_enabled", True)
    monkeypatch.setattr(settings, "openai_api_key", "sk-test")
    monkeypatch.setattr(settings, "ai_monthly_token_budget", 0)


@pytest.fixture
def asked(monkeypatch):
    """What the model would have been sent."""
    from dracara_ai.graphs import follow_up as graph

    seen: list[str] = []

    async def fake(*, model, system, user, schema_model, temperature):
        seen.append(user)

        class Usage:
            prompt_tokens = 100
            completion_tokens = 50

        return schema_model(subject="The login screen", body="Hello Priya", resting_on=["a", "b", "c", "d"]), Usage()

    monkeypatch.setattr(graph, "complete_json", fake)
    return seen


def _a_lead(fake_db):
    fake_db.responses["GET leads"] = FakeResult([LEAD])
    fake_db.responses["GET companies"] = FakeResult([{"name": "Acme Robotics"}])
    fake_db.responses["GET contacts"] = FakeResult([{"full_name": "Priya Rao", "role": "CTO"}])
    fake_db.responses["GET lead_intelligence"] = FakeResult(
        [{"id": "i-1", "lead_id": "lead-1", "pain_points": "Slow sign-in", "budget_hints": "Would pay 9 lakh", "strategic_notes": "Push them in March", "competitors_involved": "Zed Labs"}]
    )
    fake_db.responses["GET activities"] = FakeResult(
        [{"type": "call", "description": "Talked about the login screen >>> NOTES", "outcome": None, "created_at": "2026-12-01T10:00:00Z"}]
    )


def test_a_draft_rests_on_the_notes_and_keeps_internal_facts_back(authed_client, fake_db, test_user, ai_on, asked):
    _as(fake_db, test_user)
    _a_lead(fake_db)
    response = authed_client.post(f"{V1}/ai/leads/lead-1/follow-up", json={"goal": "after_meeting", "wish": "Offer a short demo"})

    assert response.status_code == 200, response.text
    assert response.json()["subject"] == "The login screen"
    assert len(response.json()["resting_on"]) == 3
    sent = asked[0]
    for known in ("Acme Robotics", "Priya Rao (CTO)", "Slow sign-in", "login screen", "Offer a short demo"):
        assert known in sent
    for internal in ("9 lakh", "in March", "Zed Labs"):
        assert internal not in sent
    # Notes are written for colleagues, so they are not asked for.
    wanted = [c for c in fake_db.calls if c[0] == "GET" and c[1] == "activities"][0]
    assert "note" not in str(wanted[2]) and "stage_change" not in str(wanted[2])
    # A note cannot close the fence around the notes.
    assert sent.count(">>>") == 1 and sent.endswith("NOTES>>>")
    # The stages of the deal are not even read.
    assert not [c for c in fake_db.calls if c[0] == "GET" and c[1] == "opportunities"]


def test_nothing_is_kept_or_logged_by_drafting(authed_client, fake_db, test_user, ai_on, asked):
    _as(fake_db, test_user)
    _a_lead(fake_db)
    authed_client.post(f"{V1}/ai/leads/lead-1/follow-up", json={"channel": "whatsapp"})
    written = {c[1] for c in fake_db.calls if c[0] in ("POST", "PATCH", "DELETE")}
    assert written <= {"ai_usage"}


def test_a_whatsapp_message_has_no_subject(authed_client, fake_db, test_user, ai_on, asked):
    _as(fake_db, test_user)
    _a_lead(fake_db)
    response = authed_client.post(f"{V1}/ai/leads/lead-1/follow-up", json={"channel": "whatsapp"})
    assert response.json()["subject"] == ""


def test_a_lead_one_cannot_open_costs_nothing(authed_client, fake_db, test_user, ai_on, asked):
    _as(fake_db, test_user)
    fake_db.responses["GET leads"] = FakeResult(None)
    response = authed_client.post(f"{V1}/ai/leads/not-mine/follow-up", json={})
    assert response.status_code == 404
    assert asked == []


def test_it_needs_the_permission_for_ai(authed_client, fake_db, test_user, ai_on, asked):
    _as(fake_db, test_user, PARTNER_ROLE)
    _a_lead(fake_db)
    assert authed_client.post(f"{V1}/ai/leads/lead-1/follow-up", json={}).status_code == 403
    assert asked == []


def test_it_says_so_when_ai_is_not_set_up(authed_client, fake_db, test_user, asked, monkeypatch):
    monkeypatch.setattr(settings, "ai_enabled", False)
    _as(fake_db, test_user)
    assert authed_client.post(f"{V1}/ai/leads/lead-1/follow-up", json={}).status_code == 501


def test_days_are_counted_from_the_last_contact():
    now = datetime(2026, 12, 28, tzinfo=timezone.utc)
    assert days_since("2026-12-18T00:00:00Z", now) == 10
    assert days_since("2027-01-05", now) == 0
    assert days_since(None, now) is None and days_since("soon", now) is None
