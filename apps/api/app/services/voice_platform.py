"""Adapter over the managed voice-AI platform (default: Vapi) that sits on top of Twilio.

Isolated behind this module so the vendor choice (Vapi vs. Retell, etc.) has contained blast
radius -- only this file's request/response shapes are vendor-specific; everything else in the
voice-agents feature talks to `create_assistant`/`update_assistant`/`place_outbound_call` and
never touches the platform's HTTP API directly.

NOTE: the exact request/response shapes below reflect Vapi's public API as documented at the
time this was written. Verify against https://docs.vapi.ai before relying on this in production
-- vendor APIs move, and this was not tested against a live account.
"""

from __future__ import annotations

import logging
from typing import Any

import httpx

from app.core.config import settings
from app.core.errors import NotConfiguredError, UpstreamError
from app.db.supabase import get_http_client
from app.domain.enums import LeadStage

logger = logging.getLogger(__name__)

#: For agents whose script sets no length.
DEFAULT_MAX_MINUTES = 15


def _require_configured() -> None:
    if not settings.voice_platform_api_key:
        raise NotConfiguredError("VOICE_PLATFORM_API_KEY is not configured")


def _headers() -> dict[str, str]:
    return {
        "Authorization": f"Bearer {settings.voice_platform_api_key}",
        "Content-Type": "application/json",
    }


#: The mid-call tools declared to the platform, mirroring `app/services/voice_tools.py::TOOLS`.
#:
#: These were previously missing entirely: the dispatcher existed and the webhook could route a
#: tool call, but no assistant was ever told the tools existed, so the model had nothing to call
#: unless someone wired it up by hand in the vendor dashboard. Declaring them here keeps the two
#: halves of the bridge in one repository.
#:
#: `call_id`, `lead_id` and `contact_id` are deliberately absent from every schema. The webhook puts
#: in the ones of the call it resolved. The model does not know them, and one that it made up (or
#: was talked into) would be a pointer into someone else's data.
TOOL_DEFINITIONS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "check_consent",
            "description": "Check whether a contact has consented to AI calls before continuing.",
            "parameters": {
                "type": "object",
                "properties": {},
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_lead_context",
            "description": "Fetch what the CRM knows about this lead: notes, follow-up date, tags.",
            "parameters": {
                "type": "object",
                "properties": {},
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "search_knowledge_base",
            "description": (
                "Look something up in this agent's uploaded documents -- pricing, packages, "
                "FAQs, delivery timelines. Use it whenever the caller asks about specifics "
                "rather than answering from memory. If it returns nothing, say you will follow "
                "up with the exact figure rather than guessing."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "What to look up, in plain words"},
                    "limit": {"type": "integer", "description": "Passages to return, 1-5"},
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "log_call_outcome",
            "description": "Record how this call went before it ends.",
            "parameters": {
                "type": "object",
                "properties": {
                    "outcome": {"type": "string"},
                    "summary": {"type": "string"},
                    "do_not_call": {
                        "type": "boolean",
                        "description": (
                            "True if they are not interested, asked not to be called or contacted "
                            "again, or asked to be removed. They are then never called again."
                        ),
                    },
                },
                "required": ["outcome"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "update_deal_stage",
            "description": "Move a deal to a new pipeline stage when the caller's answer warrants it.",
            "parameters": {
                "type": "object",
                "properties": {
                    "stage": {"type": "string", "enum": [stage.value for stage in LeadStage]},
                },
                "required": ["stage"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "book_appointment",
            "description": (
                "Book a meeting with the rep who owns this lead. Confirm the date and time with "
                "the caller before calling this."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "scheduled_at": {
                        "type": "string",
                        "description": "ISO 8601 timestamp including the timezone offset",
                    },
                    "duration_minutes": {"type": "integer"},
                },
                "required": ["scheduled_at"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "check_offer",
            "description": (
                "What to answer when they name a price or ask for a discount. Always use this; "
                "never decide on a price yourself."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "item": {
                        "type": "string",
                        "description": "What the price is for, as named in your price list, or 'the proposal'",
                    },
                    "their_offer": {
                        "type": "number",
                        "description": "The figure they named. Leave out if they only asked for less.",
                    },
                    "in_return": {
                        "type": "string",
                        "description": "What they offered in return, if anything, such as paying half up front",
                    },
                },
                "required": ["item"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "agree_price",
            "description": "Record a price they have clearly said yes to, after reading it back to them.",
            "parameters": {
                "type": "object",
                "properties": {
                    "item": {"type": "string"},
                    "price": {"type": "number"},
                    "terms": {"type": "string", "description": "What was agreed besides the price"},
                },
                "required": ["item", "price"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "save_caller",
            "description": "Write down who is calling and what they need.",
            "parameters": {
                "type": "object",
                "properties": {
                    "full_name": {"type": "string"},
                    "company_name": {"type": "string"},
                    "email": {"type": "string"},
                    "need": {"type": "string", "description": "What they called about, in a sentence"},
                },
                "required": ["full_name"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "request_callback",
            "description": "Ask a colleague to call this person back.",
            "parameters": {
                "type": "object",
                "properties": {
                    "reason": {"type": "string"},
                    "when": {
                        "type": "string",
                        "description": "ISO 8601 timestamp including the timezone offset, if they named a time",
                    },
                },
                "required": ["reason"],
            },
        },
    },
]


#: Tool definitions keyed by name, so a per-agent policy can select from them.
TOOLS_BY_NAME: dict[str, dict[str, Any]] = {t["function"]["name"]: t for t in TOOL_DEFINITIONS}


def _tools_for(enabled: list[str] | None) -> list[dict[str, Any]]:
    """The subset of TOOL_DEFINITIONS this agent's data-access policy allows.

    Declaring fewer tools is a usability measure, not the security boundary: the platform (or a
    model that has been talked into it) can send a tool call for anything, so the dispatcher in
    app/services/voice_tools.py checks the same policy again before doing any work.
    """
    if enabled is None:
        return TOOL_DEFINITIONS
    return [TOOLS_BY_NAME[name] for name in enabled if name in TOOLS_BY_NAME]


def _server_config() -> dict[str, Any]:
    """Where Vapi calls us back, and how we recognise it when it does.

    ``serverUrl``/``serverUrlSecret`` are gone; it is a ``server`` object now, and the secret
    is sent as a header. Setting it in ``server.headers`` rather than through a dashboard
    credential keeps the whole configuration in this repository -- and a header set here takes
    precedence over a ``credentialId`` anyway.
    """
    server: dict[str, Any] = {"url": _webhook_url("platform/events")}
    if settings.voice_platform_webhook_secret:
        server["headers"] = {"x-vapi-secret": settings.voice_platform_webhook_secret}
    return server


def _webhook_url(path: str) -> str:
    base = settings.api_public_base_url.rstrip("/") if settings.api_public_base_url else ""
    return f"{base}/api/v1/voice-webhooks/{path}"


async def _request(method: str, path: str, json_body: dict[str, Any] | None = None) -> dict[str, Any]:
    _require_configured()
    client = get_http_client()
    try:
        response = await client.request(
            method,
            f"{settings.voice_platform_api_base.rstrip('/')}{path}",
            headers=_headers(),
            json=json_body,
            timeout=httpx.Timeout(30.0, connect=10.0),
        )
    except httpx.HTTPError as exc:
        raise UpstreamError("Could not reach the voice platform") from exc

    if response.status_code >= 400:
        logger.error("voice_platform_error status=%s body=%s", response.status_code, response.text)
        raise UpstreamError("The voice platform rejected the request")
    return response.json() if response.content else {}


def assistant_body(
    *,
    name: str,
    system_prompt: str,
    disclosure_script: str,
    voice_id: str | None,
    tools: list[str] | None = None,
    handoff_number: str | None = None,
    max_minutes: int | None = None,
    metadata: dict[str, Any] | None = None,
    outbound: bool = False,
) -> dict[str, Any]:
    """Everything the platform needs to know about an agent, for one call or in general.

    ``disclosure_script`` binds to the platform's own greeting field -- never the system prompt --
    so it plays first on every call regardless of what the admin writes."""
    declared = _tools_for(tools)
    # Without this the model says goodbye and then both sides wait, at our expense.
    declared = [*declared, {"type": "endCall"}]
    if handoff_number:
        declared.append(
            {
                "type": "transferCall",
                "destinations": [
                    {
                        "type": "number",
                        "number": handoff_number,
                        "message": "One moment, I'll put you through to a colleague.",
                        "description": "A colleague. When they ask for a person, or are upset.",
                    }
                ],
            }
        )
    body: dict[str, Any] = {
        "name": name[:40],
        "firstMessage": disclosure_script,
        "firstMessageMode": "assistant-speaks-first",
        "model": {
            "provider": "openai",
            "model": settings.voice_model,
            "messages": [{"role": "system", "content": system_prompt}],
            "tools": declared,
        },
        # Re-sent on every update: an assistant that loses its server config stops calling us
        # back, and the symptom (calls that never update) looks nothing like the cause.
        "server": _server_config(),
        "serverMessages": ["status-update", "tool-calls", "end-of-call-report"],
        # A minute of grace, so that an agent told to be done in ten is not cut off in goodbye.
        "maxDurationSeconds": ((max_minutes or DEFAULT_MAX_MINUTES) + 1) * 60,
    }
    if voice_id:
        body["voice"] = {"provider": "11labs", "voiceId": voice_id}
    if metadata:
        body["metadata"] = metadata
    if outbound:
        # Hang up on a machine instead of talking to it. A message left there was never agreed to.
        body["voicemailDetection"] = {"provider": "vapi"}
    return body


async def create_assistant(**agent: Any) -> str:
    """Create the remote assistant from what :func:`assistant_body` takes. Returns its id."""
    result = await _request("POST", "/assistant", assistant_body(**agent))
    assistant_id = result.get("id")
    if not assistant_id:
        raise UpstreamError("The voice platform did not return an assistant id")
    return str(assistant_id)


async def update_assistant(platform_assistant_id: str, **agent: Any) -> None:
    await _request("PATCH", f"/assistant/{platform_assistant_id}", assistant_body(**agent))


async def place_outbound_call(
    *,
    assistant: dict[str, Any],
    to_number: str,
    from_number: str,
    platform_number_id: str | None,
) -> str:
    """Rings ``to_number`` with an assistant made for this call. Returns the platform's call id."""
    body: dict[str, Any] = {"assistant": assistant, "customer": {"number": to_number}}
    if platform_number_id:
        body["phoneNumberId"] = platform_number_id
    else:
        # A number from before numbers were connected: only with this server's own Twilio account.
        _require_configured()
        if not (settings.twilio_account_sid and settings.twilio_auth_token):
            raise NotConfiguredError(
                "This phone number is not connected yet. Connect it again under Agents, Phone numbers."
            )
        body["phoneNumber"] = {
            "twilioAccountSid": settings.twilio_account_sid,
            "twilioAuthToken": settings.twilio_auth_token,
            "twilioPhoneNumber": from_number,
        }
    result = await _request("POST", "/call", body)
    call_id = result.get("id")
    if not call_id:
        raise UpstreamError("The voice platform did not return a call id")
    return str(call_id)


async def connect_number(*, e164_number: str, account_sid: str, auth_token: str) -> str:
    """Hands a Twilio number to the platform, which then points it at itself.

    No assistant is named, so the platform asks us at every incoming call who should answer
    (``assistant-request``, see voice_webhooks). That is where limits, plan and agent are checked;
    a fixed assistant would answer whatever we think of it. The credentials go to the platform and
    are not kept here."""
    result = await _request(
        "POST",
        "/phone-number",
        {
            "provider": "twilio",
            "number": e164_number,
            "twilioAccountSid": account_sid,
            "twilioAuthToken": auth_token,
            # The number may be in use for text messages elsewhere.
            "smsEnabled": False,
            "server": _server_config(),
        },
    )
    if not result.get("id"):
        raise UpstreamError("The voice platform did not accept this phone number")
    return str(result["id"])


async def get_call(provider_call_id: str) -> dict[str, Any]:
    """What became of a call whose end was never reported to us, see phone.catch_up()."""
    return await _request("GET", f"/call/{provider_call_id}")
