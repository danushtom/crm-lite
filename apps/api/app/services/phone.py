"""Calls by AI agents, from the first ring to the bill.

* :func:`place` rings a contact: from the button on a contact, or from the queue.
* :func:`answer` decides who answers an incoming call, or whether anybody does.
* :func:`finish` ends a call once: timeline, notification, usage, and what comes next in the queue.
* :func:`work_queue` rings the people who are waiting for a call: after a form, or from a list.
* :func:`catch_up` ends calls whose end the platform never told us about.

Everything here runs as the service role, because a phone, a form and a schedule have no signed-in
user. So each query names the organization, which always comes from our own rows (the number that
was dialled, the agent, the contact) and never from what a caller or the platform claims.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.core.config import settings
from app.core.errors import APIError, ConflictError, ForbiddenError, NotConfiguredError
from app.db.supabase import SupabaseClient
from app.services import billing, call_rules, voice_platform
from app.services import voice_agents as agents
from app.services.calls import finalize_call

logger = logging.getLogger(__name__)

#: How the platform names the ways a call never became a conversation. Nothing is billed for them.
_NO_CONVERSATION = {
    "customer-did-not-answer": "No answer",
    "customer-busy": "Busy",
    "voicemail": "Reached a voicemail",
}
#: Tries for one person in the queue, and the hours between them.
MAX_TRIES = 3
HOURS_BETWEEN_TRIES = 3
#: An unknown caller who stayed this long wanted something, so they become a lead.
WORTH_A_LEAD_SECONDS = 20

_SORRY = (
    "Thank you for calling. We can't take your call right now. Please try again later. Goodbye."
)


def _now() -> datetime:
    return datetime.now(timezone.utc)


# --- What an agent is told about one call ----------------------------------------------------


async def _facts(
    db: SupabaseClient, agent: dict[str, Any], *, contact: dict[str, Any] | None,
    lead: dict[str, Any] | None, inbound: bool, note: str | None,
) -> list[str]:
    zone = "UTC"
    owner_id = (lead or {}).get("owner_id") or agent.get("created_by")
    if owner_id:
        found = await db.select(
            "users",
            params={
                "select": "timezone,full_name",
                "id": f"eq.{owner_id}",
                "organization_id": f"eq.{agent['organization_id']}",
            },
        )
        zone = (found.first() or {}).get("timezone") or "UTC"
    try:
        here = _now().astimezone(ZoneInfo(zone))
    except ZoneInfoNotFoundError:
        here, zone = _now(), "UTC"
    facts = [
        f"It is {here:%A, %d %B %Y, %H:%M} ({zone}, offset {here:%z}). Work out days such as "
        "'next Tuesday' from that, and ask which time zone they mean if they are elsewhere."
    ]
    if contact:
        who = contact.get("full_name") or "someone from our contacts"
        company = (contact.get("companies") or {}).get("name")
        facts.append(
            f"{'The number belongs to' if inbound else 'You are calling'} {who}"
            + (f" from {company}" if company else "")
            + (f", {contact['role']}" if contact.get("role") else "")
            + ("." if not inbound else ". Make sure it is them before you talk about their project.")
        )
        place = contact.get("timezone")
        if place and place != zone:
            facts.append(f"They are in the time zone {place}.")
    elif inbound:
        facts.append("We don't know this number. Find out who it is and what they need.")
    if note:
        facts.append(f"Why we are calling: {note}" if not inbound else note)
    return facts


async def _assistant(
    db: SupabaseClient, agent: dict[str, Any], call: dict[str, Any], *,
    organization_name: str, contact: dict[str, Any] | None, lead: dict[str, Any] | None,
    note: str | None,
) -> dict[str, Any]:
    inbound = call["direction"] == "inbound"
    script = agent.get("script") or {}
    prompt = agents.compile_system_prompt(
        script=script,
        data_access=agent.get("data_access"),
        name=agent.get("name") or "",
        persona_name=agent.get("persona_name"),
        role_title=agent.get("role_title"),
        organization_name=organization_name,
        negotiation=agent.get("negotiation"),
        call_facts=await _facts(db, agent, contact=contact, lead=lead, inbound=inbound, note=note),
        inbound=inbound,
        can_transfer=bool(agent.get("handoff_number")),
    )
    return voice_platform.assistant_body(
        name=agent.get("name") or "Agent",
        system_prompt=prompt,
        disclosure_script=agent["disclosure_script"],
        voice_id=agent.get("voice_id"),
        tools=agents.tools_of(agent, inbound=inbound),
        handoff_number=agent.get("handoff_number"),
        max_minutes=script.get("max_minutes"),
        # How the platform's events find their way back to this row.
        metadata={"call_id": call["id"]},
        outbound=not inbound,
    )


def _snapshot(agent: dict[str, Any], note: str | None) -> dict[str, Any]:
    """Kept with the call, because the agent can be re-scripted tomorrow and "what was it told
    when it said that?" is the first question asked about a call that went wrong. Without the
    lowest prices: whoever sees the call may not be somebody who should know them."""
    return {
        "script": agent.get("script"),
        "data_access": agent.get("data_access"),
        "persona_name": agent.get("persona_name"),
        "role_title": agent.get("role_title"),
        "context_note": note,
    }


async def _organization(db: SupabaseClient, organization_id: str) -> dict[str, Any]:
    found = await db.select(
        "organizations",
        params={
            "select": "id,name,ai_calling_compliance_ack_at,ai_call_hours_start,ai_call_hours_end,"
            "deletion_requested_at",
            "id": f"eq.{organization_id}",
        },
    )
    return found.one("Organization")


async def _may_call(db: SupabaseClient, organization_id: str) -> bool:
    """Whether the plan has AI agents right now. A missing row fails open, as the plan gate does."""
    found = await db.select(
        "organization_subscriptions",
        params={"select": "*", "organization_id": f"eq.{organization_id}"},
    )
    row = found.first()
    return row is None or billing.entitlements(row).has(billing.FEATURE_VOICE_AGENTS)


async def _open(db: SupabaseClient, agent_id: str, direction: str, **row: Any) -> dict[str, Any]:
    """Starts the row of a call, or says why there is no room for it. One step in the database, so
    that two calls at the same moment can't both be the last one allowed."""
    result = await db.rpc(
        "open_call",
        {
            "p_agent": agent_id,
            "p_direction": direction,
            "p_trial_minutes": billing.TRIAL_CALL_MINUTES,
            **{f"p_{key}": value for key, value in row.items()},
        },
    )
    return result.data if isinstance(result.data, dict) else (result.first() or {})


def _limit_message(refused: dict[str, Any]) -> str:
    limit = refused.get("limit")
    return {
        "trial": f"The {limit} minutes of calls in the trial are used up. Choose a plan under "
        "Settings, Billing to go on.",
        "workspace": f"This month's limit of {limit} calls is reached. An admin can raise it under "
        "Settings, Calls.",
        "agent_limit": f"This agent has reached its limit of {limit} calls this month. An admin "
        "can raise it in the agent's settings.",
    }.get(str(refused.get("refused")), "This agent can't make calls any more.")


# --- Ringing somebody ------------------------------------------------------------------------


async def place(
    db: SupabaseClient, *, agent: dict[str, Any], contact: dict[str, Any], lead_id: str | None,
    note: str | None, initiated_by: str | None,
) -> dict[str, Any]:
    """Rings ``contact``. Both rows have to be from the same organization, which the caller of
    this function has checked. Raises an APIError with a code that says why not."""
    organization_id = agent["organization_id"]
    organization = await _organization(db, organization_id)
    if not organization.get("ai_calling_compliance_ack_at"):
        raise ForbiddenError(
            "Your organization must acknowledge AI calling compliance requirements first",
            code="compliance_ack_required",
        )
    if not agent.get("is_active"):
        raise ConflictError("This agent is switched off", code="agent_off")
    if agent.get("direction") == "inbound":
        raise ConflictError("This agent only answers calls", code="agent_inbound_only")
    if not agent.get("phone_number_id"):
        raise NotConfiguredError("This voice agent has no phone number assigned")
    number = (
        await db.select(
            "phone_numbers",
            params={
                "select": "e164_number,platform_number_id",
                "id": f"eq.{agent['phone_number_id']}",
                "organization_id": f"eq.{organization_id}",
            },
        )
    ).one("Phone number")
    if not contact.get("phone"):
        raise NotConfiguredError("This contact has no phone number on file")

    if not contact.get("ai_call_consent"):
        blocked = await db.insert(
            "calls",
            {
                "organization_id": organization_id,
                "voice_agent_id": agent["id"],
                "contact_id": contact["id"],
                "lead_id": lead_id,
                "direction": "outbound",
                "status": "no_consent_blocked",
                "to_number": contact["phone"],
                "from_number": number["e164_number"],
                "initiated_by": initiated_by,
            },
        )
        await finish(db, blocked.one("Call"))
        raise ForbiddenError("This contact has not consented to AI calls", code="no_consent")
    if not contact.get("ai_call_consent_source"):
        # Recorded before the source was asked for. A consent nobody can prove protects nobody.
        raise ForbiddenError(
            "Nobody noted how this contact agreed to AI calls. Add that on the contact first.",
            code="consent_source_missing",
        )

    to_number = call_rules.normalize(contact["phone"])
    call_rules.require_calling_hours(
        to_number,
        contact.get("timezone"),
        start=organization.get("ai_call_hours_start") or call_rules.DEFAULT_START,
        end=organization.get("ai_call_hours_end") or call_rules.DEFAULT_END,
    )

    opened = await _open(
        db, agent["id"], "outbound",
        to=to_number, **{"from": number["e164_number"]}, contact=contact["id"], lead=lead_id,
        initiated_by=initiated_by, snapshot=_snapshot(agent, note),
    )
    if not opened.get("call"):
        raise ConflictError(_limit_message(opened), code="call_limit_reached")
    call = opened["call"]
    try:
        assistant = await _assistant(
            db, agent, call, organization_name=organization.get("name") or "our team",
            contact=contact, lead=await _lead(db, organization_id, lead_id), note=note,
        )
        provider_call_id = await voice_platform.place_outbound_call(
            assistant=assistant,
            to_number=to_number,
            from_number=number["e164_number"],
            platform_number_id=number.get("platform_number_id"),
        )
    except Exception:
        # Otherwise this row sits at "queued", as if the call were still about to happen, and
        # counts towards the month's limit.
        await db.update(
            "calls",
            {"id": f"eq.{call['id']}", "organization_id": f"eq.{organization_id}"},
            {
                "status": "failed",
                "outcome": "Could not reach the voice platform",
                "finalized_at": _now().isoformat(),
            },
        )
        raise
    updated = await db.update(
        "calls",
        {"id": f"eq.{call['id']}", "organization_id": f"eq.{organization_id}", "status": "eq.queued"},
        {"provider_call_id": provider_call_id, "status": "ringing"},
    )
    row = updated.first()
    if row is None:
        # The platform's first event was faster than its answer to us.
        updated = await db.update(
            "calls",
            {"id": f"eq.{call['id']}", "organization_id": f"eq.{organization_id}"},
            {"provider_call_id": provider_call_id},
        )
        row = updated.first() or {**call, "provider_call_id": provider_call_id}
    return row


async def _lead(db: SupabaseClient, organization_id: str, lead_id: str | None) -> dict[str, Any] | None:
    if not lead_id:
        return None
    found = await db.select(
        "leads",
        params={
            "select": "id,owner_id",
            "id": f"eq.{lead_id}",
            "organization_id": f"eq.{organization_id}",
            "deleted_at": "is.null",
        },
    )
    return found.first()


# --- Answering -------------------------------------------------------------------------------


async def _who_calls(
    db: SupabaseClient, organization_id: str, number: str | None
) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    """The contact with this number, and the lead they belong to that was touched last."""
    digits = "".join(c for c in number or "" if c.isdigit())
    if len(digits) < 7:
        return None, None
    scope = {"organization_id": f"eq.{organization_id}", "deleted_at": "is.null"}
    found = await db.select(
        "contacts",
        params={
            "select": "id,full_name,role,phone,timezone,company_id,companies(name)",
            "phone_key": f"eq.{digits[-9:]}",
            "order": "updated_at.desc,id.desc",
            "limit": "10",
            **scope,
        },
    )
    # The end of a number is no proof. A number typed without its country code can only be compared
    # that way; one that has it must be the same number.
    contacts = [
        c for c in found.rows
        if call_rules.same_number(c.get("phone"), number)
        or not str(c.get("phone") or "").strip().startswith(("+", "00"))
    ]
    if not contacts:
        return None, None
    contact = contacts[0]
    clauses = [f"primary_contact_id.eq.{contact['id']}"]
    if contact.get("company_id"):
        clauses.append(f"company_id.eq.{contact['company_id']}")
    leads = await db.select(
        "leads",
        params={
            "select": "id,owner_id,primary_contact_id",
            "or": f"({','.join(clauses)})",
            "order": "updated_at.desc,id.desc",
            "limit": "10",
            **scope,
        },
    )
    rows = leads.rows
    own = next((r for r in rows if r.get("primary_contact_id") == contact["id"]), None)
    return contact, own or (rows[0] if rows else None)


async def _tell_admins(db: SupabaseClient, organization_id: str, *, title: str, body: str, key: str) -> None:
    admins = await db.select(
        "users",
        params={
            "select": "id,roles!inner(grants_full_access)",
            "organization_id": f"eq.{organization_id}",
            "is_active": "is.true",
            "roles.grants_full_access": "is.true",
            "limit": "20",
        },
    )
    for admin in admins.rows:
        try:
            await db.insert(
                "notifications",
                {
                    "user_id": admin["id"], "type": "call_limit", "title": title, "body": body,
                    "dedupe_key": f"{key}:{admin['id']}", "metadata": {},
                },
            )
        except ConflictError:
            pass  # Told already.


async def answer(db: SupabaseClient, message: dict[str, Any]) -> dict[str, Any]:
    """The platform's question who should take an incoming call. It wants to know within seconds,
    while the caller hears it ring."""
    ringing = message.get("call") or {}
    number_id = ringing.get("phoneNumberId") or (message.get("phoneNumber") or {}).get("id")
    dialled = (
        (ringing.get("phoneNumber") or {}).get("number") or (message.get("phoneNumber") or {}).get("number")
    )
    caller = (ringing.get("customer") or message.get("customer") or {}).get("number")
    if not number_id and not dialled:
        return {"error": _SORRY}
    found = await db.select(
        "phone_numbers",
        params={
            "select": "organization_id,e164_number,assigned_voice_agent_id",
            **({"platform_number_id": f"eq.{number_id}"} if number_id else {"e164_number": f"eq.{dialled}"}),
        },
    )
    number = found.first()
    if number is None or not number.get("assigned_voice_agent_id"):
        logger.warning("voice_inbound_nobody_assigned number_id=%s", number_id)
        return {"error": _SORRY}
    organization_id = number["organization_id"]
    agent = (
        await db.select(
            "voice_agents",
            params={
                "select": "*",
                "id": f"eq.{number['assigned_voice_agent_id']}",
                "organization_id": f"eq.{organization_id}",
                "deleted_at": "is.null",
            },
        )
    ).first()
    if agent is None:
        return {"error": _SORRY}
    # Where a call goes that the agent can't take: a person's phone, if there is one.
    instead: dict[str, Any] = {"error": _SORRY}
    if agent.get("handoff_number"):
        instead = {
            "destination": {
                "type": "number",
                "number": agent["handoff_number"],
                "message": "One moment, I'll put you through.",
            }
        }
    organization = await _organization(db, organization_id)
    if (
        not agent.get("is_active")
        or agent.get("direction") == "outbound"
        or not organization.get("ai_calling_compliance_ack_at")
        or organization.get("deletion_requested_at")
        or not await _may_call(db, organization_id)
    ):
        logger.info("voice_inbound_not_taken agent=%s", agent["id"])
        return instead

    contact, lead = await _who_calls(db, organization_id, caller)
    opened = await _open(
        db, agent["id"], "inbound",
        to=number["e164_number"], **{"from": caller or ""},
        contact=(contact or {}).get("id"), lead=(lead or {}).get("id"),
        snapshot=_snapshot(agent, None), provider_call_id=ringing.get("id"),
    )
    if not opened.get("call"):
        await _tell_admins(
            db, organization_id,
            title=f"{agent.get('name') or 'An agent'} had to turn away a call",
            body=_limit_message(opened),
            key=f"call_limit:{_now():%Y-%m-%d}:{agent['id']}",
        )
        return instead
    return {
        "assistant": await _assistant(
            db, agent, opened["call"], organization_name=organization.get("name") or "our team",
            contact=contact, lead=lead, note=None,
        )
    }


# --- The end of a call -----------------------------------------------------------------------


def outcome_of(reason: str | None) -> tuple[str, str | None] | None:
    """(status, outcome) for the platform's reason why a call ended, if it says that there was no
    conversation. None for a call that simply ended."""
    reason = (reason or "").lower()
    if reason in _NO_CONVERSATION:
        return "failed", _NO_CONVERSATION[reason]
    return None


async def finish(db: SupabaseClient, call: dict[str, Any]) -> bool:
    """Ends ``call``, a complete ``calls`` row, exactly once: however often the platform reports the
    end, there is one entry on the timeline and one on the bill."""
    result = await db.rpc(
        "close_call", {"p_call": call["id"], "p_cents_per_minute": billing.CALL_CENTS_PER_MINUTE}
    )
    if result.data is not True:
        return False
    if (
        call.get("direction") == "inbound"
        and call.get("status") == "completed"
        and not call.get("lead_id")
        and call.get("from_number")
        and int(call.get("duration_seconds") or 0) >= WORTH_A_LEAD_SECONDS
    ):
        try:
            call = {**call, **await save_caller(db, call, full_name=None, company_name=None)}
        except Exception:
            logger.exception("voice_caller_not_saved call=%s", call["id"])
    await finalize_call(db, call)
    await _after_queue(db, call)
    return True


async def _responsible(db: SupabaseClient, call: dict[str, Any]) -> str:
    """Who takes over what an agent started: the first person it is shared with, or an admin."""
    from app.services.lead_capture import resolve_owner

    found = await db.select(
        "voice_agent_controllers",
        params={
            "select": "user_id",
            "voice_agent_id": f"eq.{call['voice_agent_id']}",
            "organization_id": f"eq.{call['organization_id']}",
            "order": "created_at.asc,user_id.asc",
            "limit": "1",
        },
    )
    return await resolve_owner(
        db, call["organization_id"], (found.first() or {}).get("user_id")
    )


async def save_caller(
    db: SupabaseClient, call: dict[str, Any], *, full_name: str | None, company_name: str | None,
    email: str | None = None, need: str | None = None,
) -> dict[str, Any]:
    """Makes the person on the phone a contact with a lead, and ties the call to it. Returns what
    changed on the call. Someone we know already keeps their record."""
    from app.services.lead_capture import find_or_create_company

    organization_id = call["organization_id"]
    owner_id = await _responsible(db, call)
    changes: dict[str, Any] = {}
    contact_id = call.get("contact_id")
    company_id: str | None = None
    if contact_id:
        known = await db.select(
            "contacts",
            params={
                "select": "company_id",
                "id": f"eq.{contact_id}",
                "organization_id": f"eq.{organization_id}",
            },
        )
        company_id = (known.first() or {}).get("company_id")
    name = " ".join((full_name or "").split())[:200] or f"Caller {call.get('from_number') or ''}".strip()
    if not company_id:
        company_id = await find_or_create_company(
            db,
            organization_id=organization_id,
            name=" ".join((company_name or "").split())[:200] or name,
            created_by=owner_id,
        )
    if not contact_id:
        contact = await db.insert(
            "contacts",
            {
                "company_id": company_id,
                "full_name": name,
                "email": email,
                "phone": call.get("from_number") or None,
                "source": "other",
                "is_primary": False,
                # They rang us. That is no permission for a machine to ring them.
                "ai_call_consent": False,
            },
        )
        contact_id = changes["contact_id"] = str(contact.one("Contact")["id"])
    if not call.get("lead_id"):
        lead = await db.insert(
            "leads",
            {
                "company_id": company_id,
                "primary_contact_id": contact_id,
                "owner_id": owner_id,
                "project_type": "other",
                "lead_source": "other",
                "last_contact_date": _now().isoformat(),
                "tags": ["phone call"],
            },
        )
        changes["lead_id"] = str(lead.one("Lead")["id"])
    if need and changes.get("lead_id"):
        await db.insert(
            "activities",
            {
                "lead_id": changes["lead_id"],
                "type": "note",
                "description": f"{name} called: {need}"[:2000],
                "actor_type": "system",
                "performed_by": None,
            },
        )
    if changes:
        await db.update(
            "calls",
            {"id": f"eq.{call['id']}", "organization_id": f"eq.{organization_id}"},
            changes,
        )
    return changes


async def catch_up(db: SupabaseClient) -> int:
    """Ends calls whose end we were never told about, by asking the platform. An event can get lost
    when this server restarts, and with it the timeline entry and the bill."""
    since = (_now() - timedelta(minutes=15)).isoformat()
    stale = await db.select(
        "calls",
        params={
            "select": "*",
            "finalized_at": "is.null",
            "updated_at": f"lt.{since}",
            "order": "created_at.asc,id.asc",
            "limit": "20",
        },
    )
    done = 0
    for call in stale.rows:
        report: dict[str, Any] = {}
        if call.get("provider_call_id"):
            try:
                report = await voice_platform.get_call(call["provider_call_id"])
            except APIError:
                # Not to be told apart from an outage, so only give up after a day.
                if (billing.parse_instant(call.get("created_at")) or _now()) > _now() - timedelta(days=1):
                    continue
        if report and str(report.get("status")) not in {"ended", "not-found", "deletion-failed"}:
            continue
        changes = changes_from({"call": report, **report}, call) if report else {}
        if "ended_at" not in changes and not call.get("ended_at"):
            changes |= {"status": "failed", "outcome": "The end of this call was never reported"}
        else:
            changes.setdefault("status", "completed")
        updated = await db.update(
            "calls",
            {"id": f"eq.{call['id']}", "organization_id": f"eq.{call['organization_id']}"},
            changes,
        )
        done += await finish(db, updated.first() or {**call, **changes})
    return done


def changes_from(message: dict[str, Any], call: dict[str, Any]) -> dict[str, Any]:
    """What a report by the platform changes on ``call``."""
    payload = message.get("call") or {}
    artifact = message.get("artifact") or {}
    analysis = message.get("analysis") or {}
    changes: dict[str, Any] = {}
    started = message.get("startedAt") or payload.get("startedAt")
    ended = message.get("endedAt") or payload.get("endedAt")
    if started:
        changes["started_at"] = started
    if ended:
        changes["ended_at"] = ended
    seconds = message.get("durationSeconds")
    if seconds is None:
        begin, end = billing.parse_instant(started), billing.parse_instant(ended)
        seconds = (end - begin).total_seconds() if begin and end else None
    if isinstance(seconds, (int, float)) and seconds >= 0:
        changes["duration_seconds"] = round(seconds)
    recording = artifact.get("recordingUrl") or (artifact.get("recording") or {}).get("stereoUrl")
    if recording:
        changes["recording_url"] = recording
    if artifact.get("transcript"):
        changes["transcript"] = artifact["transcript"]
    # What the agent itself wrote down (log_call_outcome) is worth more.
    summary = message.get("summary") or analysis.get("summary")
    if summary and not call.get("summary"):
        changes["summary"] = summary
    none = outcome_of(message.get("endedReason") or payload.get("endedReason"))
    if none:
        changes["status"], changes["outcome"] = none
    if not call.get("provider_call_id") and payload.get("id"):
        changes["provider_call_id"] = payload["id"]
    return changes


# --- People who are waiting for a call -------------------------------------------------------


async def _set_queue(db: SupabaseClient, entry_id: str, **changes: Any) -> None:
    await db.update("call_queue", {"id": f"eq.{entry_id}"}, changes)


async def _after_queue(db: SupabaseClient, call: dict[str, Any]) -> None:
    """If this call was made for someone in the queue: they are done, or tried again later."""
    if call.get("direction") != "outbound":
        return
    found = await db.select(
        "call_queue",
        params={"select": "id,attempts", "call_id": f"eq.{call['id']}", "status": "eq.calling"},
    )
    entry = found.first()
    if entry is None:
        return
    if call.get("status") == "completed":
        await _set_queue(db, entry["id"], status="done", detail=None)
    elif entry["attempts"] < MAX_TRIES:
        later = _now() + timedelta(hours=HOURS_BETWEEN_TRIES)
        await _set_queue(
            db, entry["id"], status="waiting", due_at=later.isoformat(),
            detail=call.get("outcome") or "Not reached",
        )
    else:
        await _set_queue(
            db, entry["id"], status="skipped",
            detail=f"{call.get('outcome') or 'Not reached'}, after {MAX_TRIES} tries",
        )


async def work_queue(db: SupabaseClient) -> int:
    """Rings everyone whose time has come. Called every minute by the worker."""
    if not settings.voice_platform_api_key:
        return 0
    claimed = await db.rpc("claim_queued_calls", {})
    placed = 0
    for entry in claimed.rows:
        try:
            placed += await _ring(db, entry)
        except Exception:
            logger.exception("voice_queue_failed entry=%s", entry["id"])
            await _set_queue(
                db, entry["id"], status="waiting" if entry["attempts"] < MAX_TRIES else "skipped",
                due_at=(_now() + timedelta(minutes=10)).isoformat(), detail="Something went wrong",
            )
    return placed


async def _ring(db: SupabaseClient, entry: dict[str, Any]) -> bool:
    scope = {"organization_id": f"eq.{entry['organization_id']}", "deleted_at": "is.null"}
    agent = (
        await db.select("voice_agents", params={"select": "*", "id": f"eq.{entry['voice_agent_id']}", **scope})
    ).first()
    contact = (
        await db.select(
            "contacts",
            params={"select": "*,companies(name)", "id": f"eq.{entry['contact_id']}", **scope},
        )
    ).first()
    if agent is None or contact is None:
        await _set_queue(db, entry["id"], status="skipped", detail="The agent or contact was deleted")
        return False
    if not await _may_call(db, entry["organization_id"]):
        await _set_queue(db, entry["id"], status="skipped", detail="The plan has no AI agents")
        return False
    try:
        call = await place(
            db, agent=agent, contact=contact, lead_id=entry.get("lead_id"),
            note=entry.get("note"), initiated_by=entry.get("created_by"),
        )
    except APIError as exc:
        tries = max(0, entry["attempts"] - 1)  # Nobody's phone has rung.
        if exc.code == "outside_calling_hours":
            organization = await _organization(db, entry["organization_id"])
            opens = call_rules.next_opening(
                call_rules.normalize(contact["phone"]), contact.get("timezone"),
                start=organization.get("ai_call_hours_start") or call_rules.DEFAULT_START,
                end=organization.get("ai_call_hours_end") or call_rules.DEFAULT_END,
            )
            await _set_queue(
                db, entry["id"], status="waiting", attempts=tries,
                due_at=(opens or _now() + timedelta(hours=1)).isoformat(),
                detail="Waiting for a good hour where they are",
            )
        elif exc.code in {"call_limit_reached", "agent_off"}:
            await _set_queue(
                db, entry["id"], status="waiting", attempts=tries,
                due_at=(_now() + timedelta(hours=1)).isoformat(), detail=exc.detail,
            )
        elif exc.status_code >= 500 and exc.code != "not_configured" and entry["attempts"] < MAX_TRIES:
            await _set_queue(
                db, entry["id"], status="waiting",
                due_at=(_now() + timedelta(minutes=10)).isoformat(), detail=exc.detail,
            )
        else:
            await _set_queue(db, entry["id"], status="skipped", detail=exc.detail)
        return False
    await _set_queue(db, entry["id"], call_id=call["id"], detail=None)
    # A line that is busy can be reported before the queue knew which call was its own.
    now = await db.select(
        "calls",
        params={
            "select": "*",
            "id": f"eq.{call['id']}",
            "organization_id": f"eq.{entry['organization_id']}",
            "finalized_at": "not.is.null",
        },
    )
    over = now.first()
    if over is not None:
        await _after_queue(db, over)
    return True


async def enqueue(
    db: SupabaseClient, *, agent_id: str, contact_id: str, lead_id: str | None, reason: str,
    note: str | None = None, due_at: datetime | None = None, created_by: str | None = None,
) -> bool:
    """False if this agent already has this person on its list."""
    try:
        await db.insert(
            "call_queue",
            {
                "voice_agent_id": agent_id, "contact_id": contact_id, "lead_id": lead_id,
                "reason": reason, "note": note, "due_at": (due_at or _now()).isoformat(),
                "created_by": created_by,
            },
        )
    except ConflictError:
        return False
    return True
