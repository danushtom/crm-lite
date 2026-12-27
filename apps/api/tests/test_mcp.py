"""AI apps from outside: the protocol, who gets in, and what they can reach."""

from __future__ import annotations

import json
from typing import Any, Iterator

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.core import security
from app.core.config import settings
from app.main import create_app
from app.services.mcp_tools import BY_NAME, TOOLS, slim
from tests.conftest import FakeDb, make_token

SECRET = "test-secret-at-least-32-bytes-long!!"
APP = "9b2f6f0e-0000-4000-8000-000000000001"
ORG = "aaaaaaaa-0000-4000-8000-000000000001"
LEAD = "bbbbbbbb-0000-4000-8000-000000000001"

PROFILE = {
    "id": "11111111-2222-3333-4444-555555555555",
    "email": "agent@example.com",
    "full_name": "Asha",
    "organization_id": ORG,
    "role_id": "cccccccc-0000-4000-8000-000000000001",
    "is_active": True,
    "has_ai_seat": True,
    "roles": {"id": "cccccccc-0000-4000-8000-000000000001", "name": "Agent", "grants_full_access": False,
              "role_permissions": [{"permissions": {"resource": "ai", "action": "read"}}]},
    "organizations": {"name": "Acme"},
}


@pytest.fixture
def db() -> FakeDb:
    return FakeDb({"GET users": [PROFILE], "GET companies": [{"id": LEAD, "name": "Palm", "organization_id": ORG, "website": None}]})


@pytest.fixture
def crm(monkeypatch, db) -> Iterator[TestClient]:
    """The real way in, with only the database replaced: tokens are checked for real."""
    monkeypatch.setattr(settings, "mcp_enabled", True)
    monkeypatch.setattr(settings, "supabase_url", "https://project.supabase.test")
    monkeypatch.setattr(settings, "supabase_jwt_secret", SECRET)
    monkeypatch.setattr(settings, "api_public_base_url", "https://api.example.com")
    security.reset_jwk_client()
    app = create_app()
    app.dependency_overrides[deps.get_db] = lambda: db
    app.dependency_overrides[deps.get_admin_db] = lambda: db
    with TestClient(app) as client:
        yield client


def headers(**claims: Any) -> dict[str, str]:
    return {"Authorization": f"Bearer {make_token(SECRET, **({'client_id': APP} | claims))}"}


def ask(crm: TestClient, method: str, params: dict | None = None, **claims: Any):
    body = {"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}
    return crm.post("/mcp", json=body, headers=headers(**claims))


def use(crm: TestClient, name: str, args: dict | None = None, **claims: Any) -> tuple[str, bool]:
    result = ask(crm, "tools/call", {"name": name, "arguments": args or {}}, **claims).json()["result"]
    return result["content"][0]["text"], result["isError"]


def test_an_app_learns_where_to_sign_in(crm):
    answer = crm.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "ping"})
    at = "https://api.example.com/.well-known/oauth-protected-resource/mcp"
    assert answer.status_code == 401
    assert answer.headers["www-authenticate"] == f'Bearer resource_metadata="{at}"'
    about = crm.get("/.well-known/oauth-protected-resource/mcp").json()
    assert about["resource"] == "https://api.example.com/mcp"
    # Exactly the issuer that the tokens name, or apps refuse the sign-in.
    assert about["authorization_servers"] == [settings.jwt_issuer] == ["https://project.supabase.test/auth/v1"]


def test_only_tokens_of_apps_get_in_and_only_here(crm):
    assert ask(crm, "ping").status_code == 200
    for wrong in ({"client_id": None}, {"exp": 1}, {"aud": "someone-else"}, {"iss": "https://evil.test"}):
        refused = ask(crm, "ping", **wrong)
        assert refused.status_code == 401 and 'error="invalid_token"' in refused.headers["www-authenticate"], wrong
    # What an app can do is a list. The rest of the API does not know its token.
    refused = crm.get("/api/v1/companies", headers=headers())
    assert refused.status_code == 403 and refused.json()["code"] == "ai_app_not_here"
    assert crm.get("/api/v1/companies", headers=headers(client_id=None)).status_code == 200
    # Nobody can claim to be inside.
    for name in ("crm.inside", "X-Crm-Inside"):
        assert crm.get("/api/v1/companies", headers=headers() | {name: "true"}).status_code == 403


def test_it_is_off_until_the_operator_turns_it_on(crm, monkeypatch):
    monkeypatch.setattr(settings, "mcp_enabled", False)
    assert ask(crm, "ping").status_code == 404
    assert crm.get("/.well-known/oauth-protected-resource").status_code == 404


def test_tools_work_as_the_person(crm, db):
    said, wrong = use(crm, "find_companies", {"search": "Pal", "limit": 5})
    assert not wrong and "Palm" in said
    # Whose it is, and what is empty, is of no use to anyone.
    assert ORG not in said and "website" not in said
    said, wrong = use(crm, "who_am_i")
    assert not wrong and "Asha" in said and "ai.read" in said


def test_mistakes_are_told_in_words(crm):
    for name, args, words in (
        ("get_lead", {}, "lead_id is missing"),
        ("find_companies", {"colour": "red"}, "There is no colour here"),
        ("add_company", {"name": "Moss", "segment": "huge"}, "segment"),
        ("get_lead", {"lead_id": "../users"}, ""),
    ):
        said, wrong = use(crm, name, args)
        assert wrong and words in said, (name, said)
    answer = ask(crm, "tools/call", {"name": "delete_everything", "arguments": {}}).json()
    assert answer["error"]["code"] == -32602


def test_an_admin_decides_who_may_bring_an_app(crm, db):
    db.responses["GET organization_subscriptions"] = [{
        "organization_id": ORG, "plan": "growth", "status": "active", "trial_ends_at": None, "current_period_end": "2099-01-01T00:00:00+00:00", "seats": 5, "ai_seats": 1,
    }]
    assert not use(crm, "find_companies")[1]
    db.responses["GET users"] = [PROFILE | {"has_ai_seat": False}]
    said, wrong = use(crm, "find_companies")
    assert wrong and "AI seat" in said
    without = PROFILE | {"roles": PROFILE["roles"] | {"role_permissions": []}}
    db.responses["GET users"] = [without]
    said, wrong = use(crm, "find_companies")
    assert wrong and "ai.read" in said
    db.responses["GET users"] = [PROFILE | {"is_active": False}]
    said, wrong = use(crm, "find_companies")
    assert wrong and "revoked" in said


def test_two_step_sign_in_is_not_left_out(crm, db):
    """The database hides everything from a session without the second step."""
    db.responses["GET users"] = []
    said, wrong = use(crm, "find_companies", aal="aal1")
    assert wrong and "second step" in said


def test_old_and_new_versions_are_spoken(crm):
    begun = ask(crm, "initialize", {"protocolVersion": "2025-06-18"}).json()["result"]
    assert begun["protocolVersion"] == "2025-06-18" and "leads" in begun["instructions"]
    assert ask(crm, "initialize", {"protocolVersion": "1999-01-01"}).json()["result"]["protocolVersion"] == "2025-11-25"
    news = crm.post("/mcp", json={"jsonrpc": "2.0", "method": "notifications/initialized"}, headers=headers())
    assert news.status_code == 202
    several = crm.post("/mcp", json=[{"jsonrpc": "2.0", "id": 1, "method": "ping"}, {"jsonrpc": "2.0", "method": "x"}, 5], headers=headers()).json()
    assert [one["id"] for one in several] == [1, None]

    meta = {"io.modelcontextprotocol/protocolVersion": "2026-07-28"}
    body = {"jsonrpc": "2.0", "id": "a", "method": "tools/call", "params": {"name": "who_am_i", "_meta": meta}}
    full = {"MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call", "Mcp-Name": "who_am_i"}
    answer = crm.post("/mcp", json=body, headers=headers() | full).json()
    assert answer["id"] == "a" and answer["result"]["resultType"] == "complete", answer
    for name in full:
        some = {k: v for k, v in full.items() if k != name}
        assert crm.post("/mcp", json=body, headers=headers() | some).json()["error"]["code"] == -32020, name
    body["method"] = "server/discover"
    found = crm.post("/mcp", json=body, headers=headers() | full | {"Mcp-Method": "server/discover"}).json()["result"]
    assert "2026-07-28" in found["supportedVersions"]
    assert crm.post("/mcp", content="{", headers=headers()).json()["error"]["code"] == -32700


def test_every_tool_leads_somewhere_and_takes_what_it_accepts(crm):
    """What a tool offers has to be known to the address behind it."""
    api = create_app().openapi()
    def fields(schema: dict[str, Any]) -> set[str]:
        return set(api["components"]["schemas"][schema["$ref"].rsplit("/", 1)[-1]]["properties"])
    for tool in TOOLS:
        there = api["paths"]["/api/v1" + tool.path][tool.method.lower()]
        known = {one["name"] for one in there.get("parameters", [])}
        if body := there.get("requestBody"):
            known |= fields(body["content"]["application/json"]["schema"])
        assert set(tool.takes) <= known, (tool.name, set(tool.takes) - known)
        assert all(one.get("description") for one in tool.takes.values()), tool.name
        assert set(tool.needs) <= set(tool.takes), tool.name
        # Nothing here deletes, calls, invites or spends.
        assert tool.method in ("GET", "POST", "PATCH") and not any(word in tool.path for word in ("billing", "invite", "place", "roles", "/ai/")), tool.name
    assert len(BY_NAME) == len(TOOLS)


def test_long_answers_are_cut():
    cut = slim({"items": list(range(150)), "text": "x" * 7000, "empty": [], "organization_id": "o"})
    assert set(cut) == {"items", "text"} and cut["items"][-1] == "and 50 more that are not shown" and cut["text"].endswith("it goes on]")
    json.dumps(cut)
