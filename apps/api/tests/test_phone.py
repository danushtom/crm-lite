"""Incoming calls, the end of calls, unknown callers, and the queue of people to ring."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from app.core.config import API_V1_PREFIX as V1
from app.core.config import settings
from app.core.errors import ConflictError, UpstreamError
from app.core.webhook_security import worker_token
from app.services import phone
from tests.conftest import FakeDb, FakeResult

SECRET = "test-webhook-secret"
AGENT = {
    "id": "va-1", "organization_id": "org-1", "name": "Front desk", "persona_name": "Maya",
    "direction": "both", "is_active": True, "phone_number_id": "pn-1", "created_by": "admin-1",
    "disclosure_script": "You're speaking with Maya, an AI assistant from Acme.",
    "script": {"goal": "support", "max_minutes": 8}, "data_access": {"tools": {}},
}
ORG = {"id": "org-1", "name": "Acme", "ai_calling_compliance_ack_at": "2026-12-01T00:00:00Z"}
PAID = {"plan": "scale", "status": "active", "seats": 3, "ai_seats": 1}
CALLER = "+919845000000"
KNOWN = {"id": "contact-1", "full_name": "Priya", "phone": "98450 00000", "company_id": "co-1",
         "companies": {"name": "Northwind"}}
NOW = datetime(2026, 12, 25, 20, 0, tzinfo=timezone.utc)  # Noon in San Francisco.


@pytest.fixture(autouse=True)
def _clock(monkeypatch):
    monkeypatch.setattr("app.services.call_rules._now", lambda: NOW)
    monkeypatch.setattr(phone, "_now", lambda: NOW)


def office(**changes) -> FakeDb:
    """A workspace with one agent on one number."""
    responses = {
        "GET phone_numbers": {"organization_id": "org-1", "e164_number": "+14155550100", "assigned_voice_agent_id": "va-1"},
        "GET voice_agents": AGENT,
        "GET organizations": ORG,
        "GET organization_subscriptions": PAID,
        "GET contacts": [],
        "GET users": [{"id": "admin-1", "timezone": "Asia/Kolkata"}],
        "RPC open_call": {"call": {"id": "call-1", "organization_id": "org-1", "voice_agent_id": "va-1", "direction": "inbound"}},
        "RPC close_call": True,
    }
    responses.update(changes)
    return FakeDb({k: v if isinstance(v, FakeResult) else FakeResult(v) for k, v in responses.items()})


def ring():
    return {
        "type": "assistant-request",
        "call": {"id": "provider-1", "phoneNumberId": "platform-number-1", "customer": {"number": CALLER}},
    }


def sent(db, method, table):
    return [c[2] for c in db.calls if c[0] == method and c[1] == table]


# --- Answering -------------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_an_incoming_call_is_answered_by_the_agent_on_that_number():
    db = office()
    answer = await phone.answer(db, ring())

    assistant = answer["assistant"]
    assert assistant["firstMessage"] == AGENT["disclosure_script"]
    assert assistant["metadata"] == {"call_id": "call-1"}
    assert assistant["maxDurationSeconds"] == 9 * 60
    assert "voicemailDetection" not in assistant
    prompt = assistant["model"]["messages"][0]["content"]
    assert "This time they called us" in prompt and "We don't know this number" in prompt
    # The day, where the people of the workspace are.
    assert "Saturday, 26 December 2026, 01:30" in prompt
    names = [t["function"]["name"] for t in assistant["model"]["tools"] if "function" in t]
    assert {"save_caller", "request_callback"} <= set(names)
    opened = sent(db, "POST", "rpc/open_call")[0]["payload"]
    assert (opened["p_direction"], opened["p_from"], opened["p_provider_call_id"]) == ("inbound", CALLER, "provider-1")


@pytest.mark.asyncio
async def test_a_caller_we_know_does_not_start_from_zero():
    db = office(**{
        "GET contacts": [{**KNOWN, "phone": "+44 9845 000000", "id": "other"}, KNOWN],
        "GET leads": [{"id": "lead-9", "primary_contact_id": "x"}, {"id": "lead-1", "primary_contact_id": "contact-1"}],
    })
    answer = await phone.answer(db, ring())

    assert "Priya from Northwind" in answer["assistant"]["model"]["messages"][0]["content"]
    opened = sent(db, "POST", "rpc/open_call")[0]["payload"]
    # A number of another country with the same end is somebody else.
    assert (opened["p_contact"], opened["p_lead"]) == ("contact-1", "lead-1")
    assert sent(db, "GET", "contacts")[0]["params"]["phone_key"] == "eq.845000000"


@pytest.mark.parametrize(
    "changes",
    [
        {"GET phone_numbers": None},
        {"GET phone_numbers": {"organization_id": "org-1", "e164_number": "+1", "assigned_voice_agent_id": None}},
        {"GET voice_agents": None},
        {"GET voice_agents": {**AGENT, "is_active": False}},
        {"GET voice_agents": {**AGENT, "direction": "outbound"}},
        {"GET organizations": {**ORG, "ai_calling_compliance_ack_at": None}},
        {"GET organization_subscriptions": {**PAID, "plan": "growth"}},
        {"GET organization_subscriptions": {**PAID, "status": "expired"}},
    ],
)
@pytest.mark.asyncio
async def test_a_call_nobody_may_take_is_turned_away_politely(changes):
    db = office(**changes)
    assert (await phone.answer(db, ring()))["error"].startswith("Thank you for calling")
    assert not sent(db, "POST", "rpc/open_call")


@pytest.mark.asyncio
async def test_at_the_limit_a_person_gets_the_call_and_the_admins_hear_of_it():
    db = office(**{
        "GET voice_agents": {**AGENT, "handoff_number": "+14155550199"},
        "RPC open_call": {"refused": "workspace", "used": 50, "limit": 50},
    })
    answer = await phone.answer(db, ring())

    assert answer["destination"]["number"] == "+14155550199"
    (note,) = sent(db, "POST", "notifications")
    assert note["payload"]["user_id"] == "admin-1" and "limit of 50 calls" in note["payload"]["body"]


def test_the_platform_asks_us_who_answers(authed_client, fake_db, monkeypatch):
    monkeypatch.setattr(settings, "voice_platform_webhook_secret", SECRET)
    fake_db.responses.update(office().responses)

    def ask(secret):
        return authed_client.post(
            f"{V1}/voice-webhooks/platform/events", json={"message": ring()}, headers={"X-Vapi-Secret": secret}
        )

    assert ask("wrong").status_code == 401
    assert ask(SECRET).json()["assistant"]["name"] == "Front desk"


# --- The end of a call -----------------------------------------------------------------------


def report(client, monkeypatch, message):
    monkeypatch.setattr(settings, "voice_platform_webhook_secret", SECRET)
    body = {"message": {"call": {"id": "provider-1"}, **message}}
    return client.post(f"{V1}/voice-webhooks/platform/events", json=body, headers={"X-Vapi-Secret": SECRET})


ROW = {"id": "call-1", "organization_id": "org-1", "voice_agent_id": "va-1", "direction": "outbound",
       "status": "in_progress", "lead_id": None, "provider_call_id": "provider-1"}


def test_a_call_is_over_when_its_report_arrives_not_before(authed_client, fake_db, monkeypatch):
    fake_db.responses |= {"GET calls": FakeResult(ROW), "RPC close_call": FakeResult(True)}

    report(authed_client, monkeypatch, {"type": "status-update", "status": "ended"})
    assert not sent(fake_db, "POST", "rpc/close_call")

    report(authed_client, monkeypatch, {
        "type": "end-of-call-report", "startedAt": "2026-12-25T10:00:00Z", "endedAt": "2026-12-25T10:02:05Z",
        "artifact": {"transcript": "Hello"}, "analysis": {"summary": "Wants an app"},
    })
    changes = sent(fake_db, "PATCH", "calls")[-1]["payload"]
    # No duration in the report, so it is worked out.
    assert (changes["duration_seconds"], changes["summary"], changes["status"]) == (125, "Wants an app", "completed")
    assert sent(fake_db, "POST", "rpc/close_call")[0]["payload"]["p_call"] == "call-1"


def test_nobody_answering_is_not_a_conversation(authed_client, fake_db, monkeypatch):
    fake_db.responses |= {"GET calls": FakeResult(ROW), "RPC close_call": FakeResult(True)}
    report(authed_client, monkeypatch, {"type": "end-of-call-report", "endedReason": "customer-did-not-answer"})
    changes = sent(fake_db, "PATCH", "calls")[0]["payload"]
    assert (changes["status"], changes["outcome"]) == ("failed", "No answer")


def test_a_late_report_does_not_bring_back_what_was_deleted(authed_client, fake_db, monkeypatch):
    fake_db.responses["GET calls"] = FakeResult({**ROW, "finalized_at": "2026-12-01", "content_deleted_at": "2026-12-20"})
    report(authed_client, monkeypatch, {"type": "end-of-call-report", "artifact": {"transcript": "Hello"}})
    assert not sent(fake_db, "PATCH", "calls")


@pytest.mark.asyncio
async def test_whoever_called_and_stayed_becomes_a_lead():
    ended = {**ROW, "direction": "inbound", "status": "completed", "from_number": CALLER, "duration_seconds": 40}
    db = office(**{
        "POST companies": {"id": "co-2"}, "POST contacts": {"id": "contact-2"}, "POST leads": {"id": "lead-2"},
        "GET companies": None, "GET leads": {"owner_id": "admin-1"},
    })
    assert await phone.finish(db, ended) is True

    contact = sent(db, "POST", "contacts")[0]["payload"]
    assert (contact["phone"], contact["ai_call_consent"]) == (CALLER, False)
    assert sent(db, "PATCH", "calls")[0]["payload"] == {"contact_id": "contact-2", "lead_id": "lead-2"}
    # And the call is on the timeline of that new lead.
    assert sent(db, "POST", "activities")[-1]["payload"]["lead_id"] == "lead-2"


@pytest.mark.parametrize("change", [{"duration_seconds": 5}, {"from_number": ""}, {"status": "failed"}])
@pytest.mark.asyncio
async def test_a_wrong_number_does_not(change):
    ended = {**ROW, "direction": "inbound", "status": "completed", "from_number": CALLER, "duration_seconds": 40}
    db = office()
    await phone.finish(db, {**ended, **change})
    assert not sent(db, "POST", "leads")


@pytest.mark.asyncio
async def test_a_call_ends_once():
    db = office(**{"RPC close_call": False})
    assert await phone.finish(db, {**ROW, "lead_id": "lead-1", "status": "completed"}) is False
    assert not sent(db, "POST", "activities")


@pytest.mark.asyncio
async def test_a_call_whose_end_got_lost_is_looked_up(monkeypatch):
    async def ask(_id):
        return {"status": "ended", "startedAt": "2026-12-25T10:00:00Z", "endedAt": "2026-12-25T10:01:00Z"}

    monkeypatch.setattr("app.services.voice_platform.get_call", ask)
    db = office(**{"GET calls": [{**ROW, "created_at": "2026-12-25T10:00:00Z"}]})
    assert await phone.catch_up(db) == 1
    assert sent(db, "PATCH", "calls")[0]["payload"]["duration_seconds"] == 60


# --- The queue -------------------------------------------------------------------------------

ENTRY = {"id": "q-1", "organization_id": "org-1", "voice_agent_id": "va-1", "contact_id": "contact-1",
         "lead_id": None, "note": "Asked for a call", "attempts": 1, "created_by": None}
CALLABLE = {"id": "contact-1", "full_name": "Ann", "phone": "+14155550123", "ai_call_consent": True,
            "ai_call_consent_source": "web_form", "timezone": None}


def waiting(monkeypatch, contact=None, place=None, **changes):
    monkeypatch.setattr(settings, "voice_platform_api_key", "key")

    async def ring_them(**kwargs):
        placed.append(kwargs)
        return "provider-2"

    placed: list[dict] = []
    monkeypatch.setattr("app.services.voice_platform.place_outbound_call", place or ring_them)
    db = office(**{
        "RPC claim_queued_calls": [ENTRY], "GET contacts": {**CALLABLE, **(contact or {})},
        "RPC open_call": {"call": {**ROW, "id": "call-2"}}, "GET calls": None, **changes,
    })
    return db, placed


def queue_changes(db):
    merged: dict = {}
    for write in sent(db, "PATCH", "call_queue"):
        merged |= write["payload"]
    return merged


@pytest.mark.asyncio
async def test_whoever_is_waiting_is_rung_and_the_agent_knows_why(monkeypatch):
    db, placed = waiting(monkeypatch)
    assert await phone.work_queue(db) == 1
    assert placed[0]["to_number"] == "+14155550123"
    assert "Why we are calling: Asked for a call" in placed[0]["assistant"]["model"]["messages"][0]["content"]
    assert queue_changes(db)["call_id"] == "call-2"


@pytest.mark.asyncio
async def test_in_their_night_the_call_waits_for_the_morning(monkeypatch):
    db, placed = waiting(monkeypatch, {"phone": CALLER})
    assert await phone.work_queue(db) == 0 and not placed
    changes = queue_changes(db)
    # Nine in the morning in India, and it doesn't count as a try.
    assert datetime.fromisoformat(changes["due_at"]) == datetime(2026, 12, 26, 3, 30, tzinfo=timezone.utc)
    assert (changes["status"], changes["attempts"]) == ("waiting", 0)


@pytest.mark.parametrize(
    "contact,changes,status,detail",
    [
        ({"ai_call_consent": False}, {"POST calls": ROW}, "skipped", "not consented"),
        ({}, {"RPC open_call": {"refused": "workspace", "limit": 5}}, "waiting", "limit of 5"),
        ({}, {"GET organization_subscriptions": {**PAID, "plan": "starter"}}, "skipped", "no AI agents"),
        ({}, {"GET voice_agents": {**AGENT, "is_active": False}}, "waiting", "switched off"),
        ({}, {"GET voice_agents": None}, "skipped", "deleted"),
    ],
)
@pytest.mark.asyncio
async def test_the_queue_keeps_the_same_rules_and_says_why(monkeypatch, contact, changes, status, detail):
    db, placed = waiting(monkeypatch, contact, **changes)
    assert await phone.work_queue(db) == 0 and not placed
    assert queue_changes(db)["status"] == status
    assert detail in queue_changes(db)["detail"]


@pytest.mark.asyncio
async def test_an_outage_is_tried_again(monkeypatch):
    async def down(**_kwargs):
        raise UpstreamError("Could not reach the voice platform")

    db, _ = waiting(monkeypatch, place=down)
    assert await phone.work_queue(db) == 0
    assert queue_changes(db)["status"] == "waiting"


@pytest.mark.parametrize("attempts,status", [(1, "waiting"), (3, "skipped")])
@pytest.mark.asyncio
async def test_three_tries_and_then_we_leave_them_alone(attempts, status):
    db = office(**{"GET call_queue": {"id": "q-1", "attempts": attempts}})
    await phone.finish(db, {**ROW, "status": "failed", "outcome": "No answer"})
    changes = queue_changes(db)
    assert changes["status"] == status and "No answer" in changes["detail"]
    if status == "waiting":
        assert datetime.fromisoformat(changes["due_at"]) == NOW + timedelta(hours=3)


@pytest.mark.asyncio
async def test_nobody_stands_in_the_same_queue_twice(monkeypatch):
    db = office()

    async def taken(_table, _payload):
        raise ConflictError("duplicate")

    monkeypatch.setattr(db, "insert", taken)
    assert await phone.enqueue(db, agent_id="a", contact_id="c", lead_id=None, reason="list") is False


def test_only_the_worker_wakes_the_queue(authed_client, monkeypatch):
    monkeypatch.setattr(settings, "supabase_service_role_key", "made-up-key")
    monkeypatch.setattr(settings, "voice_platform_api_key", "")
    path = f"{V1}/voice-webhooks/tick"
    assert authed_client.post(path).status_code == 401
    assert authed_client.post(path, headers={"X-Worker-Token": "made-up-key"}).status_code == 401
    done = authed_client.post(path, headers={"X-Worker-Token": worker_token()})
    assert done.json() == {"ended": 0, "placed": 0}
