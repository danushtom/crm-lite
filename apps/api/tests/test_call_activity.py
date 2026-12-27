"""The figures of the dashboard and the lists that they lead to."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from app.core.zones import day_bounds, zone_for
from tests.conftest import FakeResult


def _signed_in(fake_db, user):
    fake_db.responses["GET users"] = FakeResult(
        [{"id": user.sub, "is_active": True, "timezone": "Asia/Kolkata", "roles": {"grants_full_access": True}}]
    )

V1 = "/api/v1"
IST = ZoneInfo("Asia/Kolkata")


def _call(at: datetime, **more):
    return {
        "voice_agent_id": "va-1",
        "direction": "outbound",
        "status": "completed",
        "duration_seconds": 60,
        "created_at": at.astimezone(timezone.utc).isoformat(),
        **more,
    }


def _asked(fake_db, table="calls"):
    return [c[2]["params"] for c in fake_db.calls if c[0] == "GET" and c[1] == table]


def test_call_activity_counts_by_the_callers_own_days(authed_client, fake_db, test_user):
    _signed_in(fake_db, test_user)
    today = datetime.now(IST).replace(hour=0, minute=30, second=0, microsecond=0)
    fake_db.responses["GET calls"] = FakeResult(
        [
            # Half past midnight in India is still yesterday in Greenwich.
            _call(today),
            _call(today - timedelta(days=1), direction="inbound", duration_seconds=None, status="failed"),
            _call(today - timedelta(days=1), voice_agent_id="va-2", duration_seconds=30),
        ],
        count=5,
    )

    response = authed_client.get(f"{V1}/voice-agents/calls/activity?days=7")

    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["total"], body["total_before"], body["talk_seconds"]) == (3, 5, 90)
    assert body["complete"] is True
    assert len(body["by_day"]) == 7, "days without calls are there too"
    assert body["by_day"][-1] == {"date": today.date().isoformat(), "inbound": 0, "outbound": 1}
    assert body["by_day"][-2]["inbound"] == 1 and body["by_day"][-2]["outbound"] == 1
    assert body["by_status"] == {"completed": 2, "failed": 1}
    assert {(h["weekday"], h["hour"]) for h in body["by_hour"]} == {
        (today.weekday(), 0),
        ((today.weekday() - 1) % 7, 0),
    }
    assert [(a["voice_agent_id"], a["calls"], a["completed"]) for a in body["by_agent"]] == [
        ("va-1", 2, 1),
        ("va-2", 1, 1),
    ]
    # Nothing that was said on a call is read for a count.
    assert "transcript" not in _asked(fake_db)[0]["select"]


def test_call_activity_is_not_mistaken_for_a_call(authed_client, fake_db, test_user):
    _signed_in(fake_db, test_user)
    fake_db.responses["GET calls"] = FakeResult([], count=0)
    body = authed_client.get(f"{V1}/voice-agents/calls/activity").json()
    assert body["total"] == 0
    assert len(body["by_day"]) == 30


def test_the_call_list_cuts_a_day_where_the_chart_does(authed_client, fake_db, test_user):
    _signed_in(fake_db, test_user)
    fake_db.responses["GET calls"] = FakeResult([], count=0)

    assert authed_client.get(f"{V1}/voice-agents/calls?day=2026-12-10").status_code == 200
    # Midnight in India, not in Greenwich.
    assert _asked(fake_db)[-1]["and"] == (
        "(created_at.gte.2026-12-10T00:00:00+05:30,created_at.lt.2026-12-11T00:00:00+05:30)"
    )

    assert authed_client.get(f"{V1}/voice-agents/calls?days=30").status_code == 200
    first = datetime.fromisoformat(_asked(fake_db)[-1]["created_at"].removeprefix("gte."))
    assert first == day_bounds(datetime.now(IST).date() - timedelta(days=29), IST)[0]


def test_call_activity_is_for_those_who_may_see_the_agents(authed_client, fake_db, test_user):
    fake_db.responses["GET users"] = FakeResult([{"id": test_user.sub, "is_active": True, "roles": {}}])
    fake_db.responses["GET voice_agent_controllers"] = FakeResult([])
    assert authed_client.get(f"{V1}/voice-agents/calls/activity").status_code == 403


def test_a_day_is_as_long_as_the_clocks_make_it():
    berlin = ZoneInfo("Europe/Berlin")
    start, end = day_bounds(datetime(2026, 10, 25).date(), berlin)
    assert end.astimezone(timezone.utc) - start.astimezone(timezone.utc) == timedelta(hours=25)
    assert zone_for({"timezone": "Mars/Olympus_Mons"})[1] == "Asia/Kolkata"


def test_the_board_says_which_deals_wait_for_an_answer(authed_client, fake_db, test_user):
    row = {
        "id": "opp-1",
        "lead_id": "lead-1",
        "owner_id": test_user.sub,
        "title": "Portal",
        "stage": "proposal_sent",
        "status": "active",
    }
    fake_db.responses["GET opportunities"] = FakeResult(
        [
            {**row, "proposals": [{"status": "rejected"}, {"status": "sent"}]},
            {**row, "id": "opp-2", "proposals": [{"status": "draft"}, {"status": "accepted"}]},
            {**row, "id": "opp-3"},
        ],
        count=3,
    )
    items = authed_client.get(f"{V1}/opportunities").json()["items"]
    assert [item["awaiting_answer"] for item in items] == [True, False, False]
