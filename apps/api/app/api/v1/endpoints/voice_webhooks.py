"""Callbacks from the voice platform: call lifecycle events and mid-call tool-calling.

No `CurrentUserDep`/`DbDep`/`AdminDep` anywhere in this module -- their absence is what skips
Supabase-JWT auth entirely (the same mechanism app/api/health.py relies on), since the caller
here is the voice platform, not a logged-in user. Every route is signature-verified instead
(see app/core/webhook_security.py) and `@limiter.exempt`, matching how health probes are
exempted, so the platform's retries never compete with the per-token/IP default quota.

CRITICAL SECURITY PATTERN: a payload's own `organization_id`/metadata claims are never trusted
directly. The same applies to `voice_agent_id`, which is handed to the tool dispatcher from the
resolved `calls` row so that the agent's data-access policy is read from the agent we actually
dialled with, not from one the payload names. `organization_id` is always resolved server-side from `calls.id` (the call_id we
minted and handed to the platform with the assistant, in its `metadata`), via a service-role lookup.
Every subsequent query in this module is scoped by that resolved value, never by anything the
payload itself claims. This mirrors the only existing precedent for "org id derived from a
trusted DB lookup, not client input" in this codebase: `overdue_escalation` in
apps/worker/worker_app.py.

NOTE: the exact payload shape assumed below (Vapi's `message.type` envelope) reflects the
platform's public webhook format at the time this was written and was not verified against a
live account -- confirm against https://docs.vapi.ai/server-url before relying on it in
production.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from fastapi import APIRouter, Header, Request

from app.api.deps import AdminDbDep
from app.core.errors import UnauthorizedError
from app.core.rate_limit import limiter
from app.core.webhook_security import verify_platform_secret, verify_worker_token
from app.services import phone
from app.schemas.voice_agents import TickResult
from app.services.voice_tools import dispatch as dispatch_tool

logger = logging.getLogger(__name__)

#: Arguments a model never decides.
_OURS_TO_SAY = frozenset({"call_id", "lead_id", "contact_id", "owner_id", "organization_id"})

router = APIRouter(prefix="/voice-webhooks", tags=["Voice Webhooks"])

_STATUS_MAP = {
    "queued": "queued",
    "ringing": "ringing",
    "in-progress": "in_progress",
    "in_progress": "in_progress",
    "forwarding": "in_progress",
    "completed": "completed",
    "ended": "completed",
    "failed": "failed",
    "no-answer": "failed",
    "busy": "failed",
}


async def _resolve_call(admin_db: AdminDbDep, message: dict[str, Any]) -> dict[str, Any] | None:
    """The one trusted lookup every handler in this module keys off: our own row, found by the id
    we gave the platform for this call, or by the id the platform gave us."""
    call_payload = message.get("call") or {}
    given = [
        (call_payload.get("assistant") or {}).get("metadata"),
        (message.get("assistant") or {}).get("metadata"),
        (call_payload.get("assistantOverrides") or {}).get("metadata"),
        call_payload.get("metadata"),
        message.get("metadata"),
    ]
    call_id = next((m["call_id"] for m in given if isinstance(m, dict) and m.get("call_id")), None)
    for params in (
        {"id": f"eq.{call_id}"} if call_id else None,
        {"provider_call_id": f"eq.{call_payload['id']}"} if call_payload.get("id") else None,
    ):
        if params is None:
            continue
        found = (await admin_db.select("calls", params={"select": "*", **params})).first()
        if found is not None:
            return found
    return None


@router.post(
    "/platform/events",
    summary="Call lifecycle + tool-calling callback from the voice platform",
    description=(
        "Signature-verified, not JWT-authenticated -- the caller is the voice platform, not a "
        "logged-in user. Handles status updates, end-of-call reports, and mid-call tool calls "
        "in one consolidated route (matching the platform's single serverUrl design)."
    ),
    include_in_schema=True,
)
@limiter.exempt
async def platform_events(
    request: Request,
    admin_db: AdminDbDep,
    x_vapi_secret: str | None = Header(default=None, alias="X-Vapi-Secret"),
) -> dict[str, Any]:
    raw_body = await request.body()
    if not verify_platform_secret(x_vapi_secret):
        logger.warning("voice_webhook_secret_invalid")
        raise UnauthorizedError("Invalid webhook credentials")

    payload = await request.json()
    message = payload.get("message", payload)
    message_type = message.get("type")
    if message_type == "assistant-request":
        # Somebody is ringing, and there is no call of ours yet.
        return await phone.answer(admin_db, message)

    call = await _resolve_call(admin_db, message)
    if call is None:
        logger.warning("voice_webhook_unresolvable_call type=%s", message_type)
        return {"ignored": True}

    if message_type == "tool-calls":
        # voice_agent_id from the resolved row, so the policy enforced in voice_tools.dispatch
        # is the one belonging to the agent this call was actually placed with.
        return await _handle_tool_calls(
            admin_db, call, message
        )

    return await _handle_status_event(admin_db, call, message)


async def _handle_status_event(
    admin_db: AdminDbDep, call: dict[str, Any], message: dict[str, Any]
) -> dict[str, Any]:
    """Keeps the row up to date, and ends the call when the report about it arrives.

    The platform first says that a call has ended and then, a little later, sends the report with
    transcript, duration and recording. Only the report ends a call for us: ended at the first
    message, it would go onto the timeline without a summary and onto the bill without a duration.
    If the report never comes, phone.catch_up() fetches it."""
    if call.get("finalized_at"):
        # A late or repeated message. What it adds, such as a recording, is still worth keeping;
        # content that was deleted on purpose is not brought back.
        if call.get("content_deleted_at"):
            return {"ok": True}
    report = message.get("type") == "end-of-call-report"
    provider_status = str(message.get("status") or (message.get("call") or {}).get("status") or "").lower()
    changes = phone.changes_from(message, call)
    status = "completed" if report else _STATUS_MAP.get(provider_status)
    if status and not call.get("finalized_at"):
        changes.setdefault("status", status)
    if call.get("finalized_at"):
        changes.pop("status", None)
        changes.pop("outcome", None)
    if not changes:
        return {"ok": True}

    updated = await admin_db.update(
        "calls", {"id": f"eq.{call['id']}", "organization_id": f"eq.{call['organization_id']}"}, changes
    )
    row = updated.first() or {**call, **changes}
    # A call that never connected has no report worth waiting for.
    if report or row.get("status") == "failed":
        await phone.finish(admin_db, row)
    return {"ok": True}


async def _handle_tool_calls(
    admin_db: AdminDbDep, call: dict[str, Any], message: dict[str, Any]
) -> dict[str, Any]:
    call_id, org_id = call["id"], call["organization_id"]
    # `toolCallList` is what Vapi sends; `toolCalls` is accepted too so a payload from an
    # older account shape still dispatches rather than silently doing nothing.
    tool_calls = message.get("toolCallList") or message.get("toolCalls") or []
    results = []
    for tool_call in tool_calls:
        function = tool_call.get("function", {})
        tool_name = function.get("name", "")
        arguments = function.get("arguments") or {}
        if isinstance(arguments, str):
            # Some providers hand the model's arguments back as a JSON string.
            try:
                arguments = json.loads(arguments)
            except ValueError:
                logger.warning("voice_tool_arguments_unparsable tool=%s", tool_name)
                arguments = {}
        # Always the call this event is about, and the people on it. A model that makes one up
        # would otherwise record the outcome, or a wish not to be called again, nowhere or on
        # someone else's call. A lead can also have come about during the call (save_caller).
        arguments = {k: v for k, v in arguments.items() if k not in _OURS_TO_SAY}
        arguments["call_id"] = call_id
        for key in ("lead_id", "contact_id"):
            if call.get(key):
                arguments[key] = call[key]
        try:
            result = await dispatch_tool(
                tool_name,
                org_id,
                arguments,
                admin_db,
                voice_agent_id=call.get("voice_agent_id"),
                inbound=call.get("direction") == "inbound",
            )
        except Exception:
            logger.exception("voice_tool_call_failed tool=%s call_id=%s", tool_name, call_id)
            result = {"error": "internal error handling this tool call"}
        if tool_name in {"save_caller", "request_callback"}:
            # Several tools can come in one message, and the next one may need the new lead.
            call = (await _resolve_call(admin_db, {"metadata": {"call_id": call_id}})) or call
        # Vapi expects name + toolCallId + a string result.
        results.append(
            {
                "name": tool_name,
                "toolCallId": tool_call.get("id"),
                "result": json.dumps(result),
            }
        )
    return {"results": results}


@router.post(
    "/tick",
    response_model=TickResult,
    summary="Ring whoever is waiting for a call, and end calls that got lost",
    description=(
        "Called by the worker every minute. Not for people: it needs a token that the worker "
        "derives from the service role key, which it shares with this API."
    ),
)
@limiter.exempt
async def tick(
    request: Request,
    admin_db: AdminDbDep,
    x_worker_token: str | None = Header(default=None, alias="X-Worker-Token"),
) -> TickResult:
    if not verify_worker_token(x_worker_token):
        raise UnauthorizedError("Invalid worker token")
    # First, because a call that seems to go on forever takes a place in the queue.
    ended = await phone.catch_up(admin_db)
    return TickResult(ended=ended, placed=await phone.work_queue(admin_db))
