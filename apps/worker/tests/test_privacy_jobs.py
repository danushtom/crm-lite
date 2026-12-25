"""Deleting in other systems: nothing may be forgotten, and nothing deleted twice may fail."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import privacy_jobs  # noqa: E402
import worker_app  # noqa: E402
from tests.test_jobs import FakeSupabase  # noqa: E402

NOTES = [
    {"id": 1, "kind": "proposal_file", "ref": "opp/a.pdf", "attempts": 0},
    {"id": 2, "kind": "voice_document", "ref": "https://x/object/public/voice-agent-docs/va/b.pdf", "attempts": 0},
    {"id": 3, "kind": "voice_call", "ref": "call-1", "attempts": 0},
    {"id": 4, "kind": "voice_assistant", "ref": "asst-1", "attempts": 0},
    {"id": 5, "kind": "auth_user", "ref": "user-1", "attempts": 0},
]


class Answer:
    def __init__(self, status_code=200, text=""):
        self.status_code, self.text = status_code, text


@pytest.fixture
def web(monkeypatch):
    """Records every deletion elsewhere. Answers are chosen by a part of the address."""
    asked: list[tuple[str, dict]] = []
    answers: dict[str, Answer] = {}

    def request(method, url, *, headers, json=None, timeout=None):
        assert method == "DELETE"
        asked.append((url, headers))
        return next((a for part, a in answers.items() if part in url), Answer())

    monkeypatch.setattr(privacy_jobs.httpx, "request", request)
    monkeypatch.setattr(privacy_jobs.ENV, "supabase_url", "https://db.example.com")
    monkeypatch.setattr(privacy_jobs.ENV, "supabase_service_role_key", "service")
    monkeypatch.setattr(privacy_jobs.ENV, "voice_platform_api_key", "voice")
    monkeypatch.setattr(privacy_jobs.ENV, "ai_enabled", False)
    return type("Web", (), {"asked": asked, "answers": answers})


def removed(sb):
    return [c[2]["params"]["id"] for c in sb.calls if c[:2] == ("DELETE", "/erasures")]


def test_everything_noted_is_deleted_where_it_lives(web):
    sb = FakeSupabase({"GET /erasures": NOTES})

    assert privacy_jobs.run_delete_elsewhere(sb) == "deleted:5 failed:0 waiting:0"

    assert [url for url, _ in web.asked] == [
        "https://db.example.com/storage/v1/object/proposals/opp/a.pdf",
        "https://db.example.com/storage/v1/object/voice-agent-docs/va/b.pdf",
        "https://api.vapi.ai/call/call-1",
        "https://api.vapi.ai/assistant/asst-1",
        "https://db.example.com/auth/v1/admin/users/user-1",
    ]
    # Each system only ever sees its own key.
    for url, headers in web.asked:
        assert ("voice" in str(headers)) == ("vapi" in url)
    assert removed(sb) == [f"eq.{n['id']}" for n in NOTES]


def test_what_is_already_gone_counts_as_deleted(web):
    web.answers["/call/"] = Answer(404)
    web.answers["/proposals/"] = Answer(400, '{"statusCode":"404","error":"not_found"}')
    sb = FakeSupabase({"GET /erasures": NOTES})

    assert privacy_jobs.run_delete_elsewhere(sb).startswith("deleted:5")


def test_a_failure_is_kept_for_later_and_holds_up_nothing(web):
    web.answers["/proposals/"] = Answer(503, "down")
    sb = FakeSupabase({"GET /erasures": NOTES})

    assert privacy_jobs.run_delete_elsewhere(sb) == "deleted:4 failed:1 waiting:0"

    assert "eq.1" not in removed(sb)
    kept = next(c for c in sb.calls if c[:2] == ("PATCH", "/erasures"))[2]
    assert kept["params"] == {"id": "eq.1"}
    assert kept["json_body"]["attempts"] == 1 and "503" in kept["json_body"]["last_error"]


def test_a_missing_setting_does_not_use_up_attempts(web, monkeypatch):
    monkeypatch.setattr(privacy_jobs.ENV, "voice_platform_api_key", "")
    sb = FakeSupabase(
        {"GET /erasures": [*NOTES[2:4], {"id": 6, "kind": "vectors", "ref": "org-1", "attempts": 0}]}
    )

    assert privacy_jobs.run_delete_elsewhere(sb) == "deleted:0 failed:0 waiting:3"
    assert not web.asked
    assert [c[0] for c in sb.calls] == ["GET"]


def test_one_workspace_that_fails_does_not_stop_the_next():
    class Stubborn(FakeSupabase):
        def request(self, method, path, **kwargs):
            result = super().request(method, path, **kwargs)
            if (kwargs.get("json_body") or {}).get("p_org") == "org-1":
                raise RuntimeError("Supabase 500")
            return result

    sb = Stubborn({"GET /organizations": [{"id": "org-1"}, {"id": "org-2"}]})

    assert privacy_jobs.run_delete_workspaces(sb) == "deleted:1/2"
    # Only workspaces whose admin asked for it are ever looked at.
    assert sb.params_for("GET", "/organizations")["deletion_requested_at"] == "not.is.null"


def test_retention_goes_on_until_nothing_is_left():
    class Counting(FakeSupabase):
        left = {"/rpc/expire_call_content": [500, 20, 0], "/rpc/purge_deleted_records": [0]}

        def request(self, method, path, **kwargs):
            super().request(method, path, **kwargs)
            return self.left[path].pop(0) if path in self.left else None

    sb = Counting()

    assert privacy_jobs.run_apply_retention(sb) == "recordings:520 records:0"
    assert sb.calls[-1][1] == "/rpc/prune_history"


def test_the_jobs_are_on_the_schedule():
    tasks = {entry["task"] for entry in worker_app.app.conf.beat_schedule.values()}
    for name in ("delete_workspaces", "delete_elsewhere", "apply_retention"):
        assert f"worker_app.{name}" in tasks
        assert f"worker_app.{name}" in worker_app.app.tasks
