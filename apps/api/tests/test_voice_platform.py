"""The Vapi adapter's outgoing payload shape.

Every assertion here is a wire-format claim about someone else's API, and the whole file exists
because those claims cannot be checked any other way without a live account. They were wrong
once already, in four places at once (see the server/secret, metadata and tool-call tests
below), and the symptom of each was silence rather than an error.

`create_assistant()`'s server URL must point at the webhook route that actually exists
(voice_webhooks.py's consolidated `/voice-webhooks/platform/events`) -- a mismatch here means
every real call silently 404s on every status update and tool-call callback, since Vapi has no
way to reach this API at all. That exact mismatch existed once (a leftover
`platform/tool-call` path from an earlier draft that used separate routes per event type) and
would only have been caught against a live account; this test pins it down without one.
"""

from __future__ import annotations

import json

import pytest

from app.core.config import settings
from app.services import voice_platform


class FakeResponse:
    def __init__(self, status_code=200, json_data=None):
        self.status_code = status_code
        self._json = json_data if json_data is not None else {}
        self.content = json.dumps(self._json).encode()
        self.text = json.dumps(self._json)

    def json(self):
        return self._json


class FakeHttpClient:
    def __init__(self, response: FakeResponse | None = None):
        self.response = response or FakeResponse(200, {"id": "assistant-123"})
        self.calls: list[tuple[str, str, dict]] = []

    async def request(self, method, url, **kwargs):
        self.calls.append((method, url, kwargs))
        return self.response


@pytest.mark.asyncio
async def test_create_assistant_points_serverurl_at_the_real_webhook_route(monkeypatch):
    monkeypatch.setattr(settings, "voice_platform_api_key", "test-key", raising=False)
    monkeypatch.setattr(settings, "api_public_base_url", "https://example.ngrok.io", raising=False)
    fake_client = FakeHttpClient()
    monkeypatch.setattr("app.services.voice_platform.get_http_client", lambda: fake_client)

    await voice_platform.create_assistant(
        name="Sales Bot", system_prompt="hi", disclosure_script="This call may be recorded.", voice_id=None
    )

    _, _, kwargs = fake_client.calls[0]
    # `serverUrl`/`serverUrlSecret` are gone; it is a `server` object now.
    assert kwargs["json"]["server"]["url"] == "https://example.ngrok.io/api/v1/voice-webhooks/platform/events"
    assert "serverUrl" not in kwargs["json"]


@pytest.mark.asyncio
async def test_create_assistant_binds_disclosure_to_first_message_not_system_prompt(monkeypatch):
    """The whole point of disclosure_script being a separate argument: it must always end up
    as the platform's dedicated greeting field, never mixed into the admin's system prompt."""
    monkeypatch.setattr(settings, "voice_platform_api_key", "test-key", raising=False)
    fake_client = FakeHttpClient()
    monkeypatch.setattr("app.services.voice_platform.get_http_client", lambda: fake_client)

    await voice_platform.create_assistant(
        name="Sales Bot",
        system_prompt="Be a helpful rep. Never mention discounts.",
        disclosure_script="This call may be recorded.",
        voice_id=None,
    )

    _, _, kwargs = fake_client.calls[0]
    body = kwargs["json"]
    assert body["firstMessage"] == "This call may be recorded."
    assert body["model"]["messages"][0]["content"] == "Be a helpful rep. Never mention discounts."
    assert "This call may be recorded." not in body["model"]["messages"][0]["content"]


# --- The four shapes that were wrong -------------------------------------------------------
#
# Each of these was written from documentation and never exercised, and each failed silently:
# a rejected callback, a dropped id, an empty tool list. They are pinned here so the next
# change to this adapter has to be deliberate about them.


@pytest.mark.asyncio
async def test_the_webhook_secret_rides_as_a_header_on_the_server_object(monkeypatch):
    """Vapi has no body-signing scheme. It echoes a header we configure on the assistant, so
    the secret has to be set there -- the API previously expected an HMAC Vapi never sends,
    and rejected every callback it received."""
    monkeypatch.setattr(settings, "voice_platform_api_key", "test-key", raising=False)
    monkeypatch.setattr(settings, "api_public_base_url", "https://example.ngrok.io", raising=False)
    monkeypatch.setattr(settings, "voice_platform_webhook_secret", "shhh", raising=False)
    fake_client = FakeHttpClient()
    monkeypatch.setattr("app.services.voice_platform.get_http_client", lambda: fake_client)

    await voice_platform.create_assistant(
        name="Sales Bot", system_prompt="hi", disclosure_script="Recorded.", voice_id=None
    )

    server = fake_client.calls[0][2]["json"]["server"]
    assert server["headers"]["x-vapi-secret"] == "shhh"


@pytest.mark.asyncio
async def test_updating_an_assistant_resends_its_server_config(monkeypatch):
    """An assistant that loses its server config stops calling back, and the symptom -- calls
    that never leave 'ringing' -- looks nothing like the cause."""
    monkeypatch.setattr(settings, "voice_platform_api_key", "test-key", raising=False)
    monkeypatch.setattr(settings, "api_public_base_url", "https://example.ngrok.io", raising=False)
    monkeypatch.setattr(settings, "voice_platform_webhook_secret", "shhh", raising=False)
    fake_client = FakeHttpClient()
    monkeypatch.setattr("app.services.voice_platform.get_http_client", lambda: fake_client)

    await voice_platform.update_assistant(
        "asst-1", name="Sales Bot", system_prompt="hi", disclosure_script="Recorded.", voice_id=None
    )

    body = fake_client.calls[0][2]["json"]
    assert body["server"]["url"].endswith("/api/v1/voice-webhooks/platform/events")
    assert body["server"]["headers"]["x-vapi-secret"] == "shhh"


@pytest.mark.asyncio
async def test_call_metadata_rides_on_the_assistant(monkeypatch):
    """Metadata is not a top-level field on a call. Sent there it is dropped, and every
    callback then arrives without the call_id the webhook resolves the organization from."""
    monkeypatch.setattr(settings, "voice_platform_api_key", "test-key", raising=False)
    monkeypatch.setattr(settings, "twilio_account_sid", "AC123", raising=False)
    monkeypatch.setattr(settings, "twilio_auth_token", "token", raising=False)
    fake_client = FakeHttpClient(FakeResponse(200, {"id": "provider-call-1"}))
    monkeypatch.setattr("app.services.voice_platform.get_http_client", lambda: fake_client)

    await voice_platform.place_outbound_call(
        assistant=voice_platform.assistant_body(
            name="Ada", system_prompt="p", disclosure_script="d", voice_id=None, tools=[],
            handoff_number="+14155550199", max_minutes=5, metadata={"call_id": "call-1"}, outbound=True,
        ),
        to_number="+14155550123",
        from_number="+14155550100",
        platform_number_id="number-1",
    )

    body = fake_client.calls[0][2]["json"]
    assert body["assistant"]["metadata"] == {"call_id": "call-1"}
    assert "metadata" not in body
    # A connected number is named by its id, and no credentials go along.
    assert body["phoneNumberId"] == "number-1" and "phoneNumber" not in body
    # It can end the call, put someone through, and not go on forever.
    assert [t["type"] for t in body["assistant"]["model"]["tools"]] == ["endCall", "transferCall"]
    assert body["assistant"]["maxDurationSeconds"] == 360
