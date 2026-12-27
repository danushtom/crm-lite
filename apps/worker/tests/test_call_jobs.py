"""Waking the call queue, and reporting call minutes to the payment provider."""

from __future__ import annotations

import sys
from datetime import datetime, timezone
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import call_jobs  # noqa: E402
from env import ENV  # noqa: E402
from test_jobs import FakeSupabase  # noqa: E402

NOW = datetime(2026, 12, 25, 12, 0, tzinfo=timezone.utc)


def usage(call_id, org="org-1", at="2026-12-25T11:40:00+00:00", **row):
    return {"call_id": call_id, "organization_id": org, "direction": "inbound", "minutes": 3, "occurred_at": at, **row}


@pytest.fixture
def dodo(monkeypatch):
    monkeypatch.setattr(ENV, "dodo_payments_api_key", "test-key")
    sent = []

    def post(url, **kwargs):
        sent.append((url, kwargs))
        return httpx.Response(sent_status[0], json={"ingested_count": 1}, request=httpx.Request("POST", url))

    sent_status = [200]
    monkeypatch.setattr(call_jobs.httpx, "post", post)
    return sent, sent_status


def database(*rows):
    return FakeSupabase({
        "GET /call_usage": list(rows),
        "GET /organization_subscriptions": [{"organization_id": "org-1", "dodo_customer_id": "cus_1"}],
    })


def test_minutes_are_reported_once_under_the_id_of_the_call(dodo):
    sent, _ = dodo
    sb = database(usage("c-1"), usage("c-2", at="2026-12-24T08:00:00+00:00", direction="outbound"))
    assert call_jobs.run_report_usage(sb, now=NOW) == "reported:2"
    url, kwargs = sent[0]
    assert url == "https://test.dodopayments.com/events/ingest"
    first, late = kwargs["json"]["events"]
    assert first == {
        "event_id": "c-1", "customer_id": "cus_1", "event_name": "ai_call_minutes",
        "timestamp": "2026-12-25T11:40:00+00:00", "metadata": {"minutes": 3, "direction": "inbound"},
    }
    # Older than Dodo takes, so it is dated now instead of being lost.
    assert late["timestamp"] == NOW.isoformat()
    (marked,) = sb.writes("/call_usage")
    assert marked[2]["params"] == {"call_id": "in.(c-1,c-2)"} and marked[2]["json_body"]["reported_at"]


def test_what_did_not_arrive_is_sent_again(dodo):
    _, status = dodo
    status[0] = 503
    sb = database(usage("c-1"))
    with pytest.raises(httpx.HTTPError):
        call_jobs.run_report_usage(sb, now=NOW)
    (marked,) = sb.writes("/call_usage")
    assert "reported_at" not in marked[2]["json_body"] and "503" in marked[2]["json_body"]["report_error"]


def test_a_workspace_without_a_customer_does_not_hold_up_the_others(dodo):
    sent, _ = dodo
    sb = database(usage("c-1", org="org-2"), usage("c-2"))
    assert call_jobs.run_report_usage(sb, now=NOW) == "reported:1"
    assert [e["event_id"] for e in sent[0][1]["json"]["events"]] == ["c-2"]
    assert sb.writes("/call_usage")[0][2]["params"] == {"call_id": "in.(c-1)"}


def test_nothing_is_reported_where_nothing_is_billed(monkeypatch):
    monkeypatch.setattr(ENV, "dodo_payments_api_key", "")
    assert call_jobs.run_report_usage(database(usage("c-1")), now=NOW).startswith("skip")


def test_the_queue_is_woken_with_a_token_and_never_with_the_key(dodo, monkeypatch):
    sent, _ = dodo
    monkeypatch.setattr(ENV, "supabase_service_role_key", "made-up-key")
    call_jobs.run_call_queue()
    url, kwargs = sent[0]
    assert url.endswith("/api/v1/voice-webhooks/tick")
    assert len(kwargs["headers"]["X-Worker-Token"]) == 64 and "made-up-key" not in str(kwargs)
