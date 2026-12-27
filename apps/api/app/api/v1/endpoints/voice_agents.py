"""AI voice sales agents: CRUD, knowledge-base documents, phone numbers, call log, and
outbound call placement.

Naming: this is deliberately `voice_agents`, not `agents` -- the existing `/agents` route
already means team members (see app/api/v1/endpoints/agents.py). "Voice agents" are AI
assistants that place/receive phone calls.

Who may do what: an admin creates agents, connects phone numbers, sets prices and limits, and
shares each agent with the people who control it. Those people, if they have an AI seat, change
its script, give it documents, call with it and see its calls. Nobody else sees it at all, apart
from its calls about their own leads. The database decides all of that (``can_see_agent()`` and
``can_control_agent()`` in 20261226000000_ai_seats_and_calls.sql); the checks here exist to answer
with a reason instead of "not found". A role with ``voice_agents.write`` controls every agent.
"""

from __future__ import annotations

from collections import Counter
from datetime import date, datetime, timedelta, timezone
from typing import Annotated

from dracara_ai import voice_script
from dracara_ai.voice_templates import TEMPLATES, TEMPLATES_BY_KEY
from fastapi import APIRouter, Depends, File, Query, Response, UploadFile, status

from app.api.deps import (
    NO_AI_SEAT,
    AdminDbDep,
    AdminDep,
    CurrentUserDep,
    DbDep,
    ProfileDep,
    has_permission,
    is_full_access,
)
from app.domain.enums import CallDirection, CallStatus
from app.core.config import settings
from app.core.concurrency import IfMatchDep, set_etag, soft_delete_guarded, update_guarded
from app.core.errors import (
    APIError,
    ConflictError,
    ForbiddenError,
    NotConfiguredError,
    PaymentRequiredError,
    UnprocessableError,
)
from app.core.pagination import Page, PageParamsDep
from app.core.zones import day_bounds, zone_for
from app.schemas.common import ERROR_RESPONSES
from app.schemas.voice_agents import (
    AgentActivity,
    Call,
    CallActivity,
    CallDay,
    CallHour,
    CallListCreate,
    CallListResult,
    CallSummary,
    CancelledCalls,
    ComplianceStatus,
    ControllersUpdate,
    OutboundCallRequest,
    PhoneNumber,
    PhoneNumberCreate,
    ScriptPreview,
    ScriptPreviewRequest,
    VoiceAgent,
    VoiceAgentCreate,
    VoiceAgentDocument,
    VoiceAgentTemplate,
    VoiceAgentUpdate,
    WaitingCall,
)
from app.services import billing, call_rules, phone
from app.services import voice_agents as voice_agent_service
from app.services import storage
from app.services import voice_platform
from app.services.ai import budget as ai_budget
from app.services.ai import knowledge_base

router = APIRouter(prefix="/voice-agents", tags=["Voice Agents"])

_AGENT_SELECT = (
    "*,voice_agent_controllers(created_at,users!voice_agent_controllers_user_id_fkey("
    "id,full_name,avatar_url,has_ai_seat,is_active))"
)
#: What only an admin may change on an agent. The database refuses it as well.
_ADMIN_ONLY = frozenset({"negotiation", "monthly_call_limit", "handoff_number", "phone_number_id"})


async def _has_ai_seat(db: DbDep, profile: dict) -> bool:
    if profile.get("has_ai_seat"):
        return True
    row = await billing.load_subscription(db)
    return row is None or billing.entitlements(row).access == "trial"


async def _require_ai_seat(db: DbDep, profile: dict) -> None:
    if not await _has_ai_seat(db, profile):
        raise PaymentRequiredError(NO_AI_SEAT, code="ai_seat_required")


async def voice_reader(profile: ProfileDep, db: DbDep) -> dict:
    """Agents and calls are open to a role with ``voice_agents.read``, and to whoever an agent was
    shared with, whatever their role. What they then see is up to row-level security."""
    if has_permission(profile, "voice_agents.read") or has_permission(profile, "voice_agents.write"):
        return profile
    shared = await db.select(
        "voice_agent_controllers",
        params={"select": "voice_agent_id", "user_id": f"eq.{profile['id']}", "limit": "1"},
    )
    if shared.first() is None:
        raise ForbiddenError("This action requires the 'voice_agents.read' permission")
    return profile


ReaderDep = Annotated[dict, Depends(voice_reader)]


async def _controlled_agent(db: DbDep, profile: dict, voice_agent_id: str) -> dict:
    """The agent, if the caller controls it. An agent that was not shared with them is not visible
    to them, so it answers 404 like one that doesn't exist."""
    result = await db.select("voice_agents", params={"select": "*", "id": f"eq.{voice_agent_id}"})
    agent = result.one("Voice agent")
    await _require_ai_seat(db, profile)
    return agent


def _agent(row: dict, *, seat: bool) -> VoiceAgent:
    shared = sorted(row.get("voice_agent_controllers") or [], key=lambda c: c.get("created_at") or "")
    people = [c["users"] for c in shared if (c.get("users") or {}).get("is_active")]
    return VoiceAgent.model_validate(
        # Visible means shared or admin, so all that is missing for control is the seat.
        {**row, "controllers": people, "can_control": seat}
    )


async def _read_agent(db: DbDep, profile: dict, voice_agent_id: str, response: Response) -> VoiceAgent:
    result = await db.select(
        "voice_agents", params={"select": _AGENT_SELECT, "id": f"eq.{voice_agent_id}"}
    )
    row = result.one("Voice agent")
    set_etag(response, row)
    return _agent(row, seat=await _has_ai_seat(db, profile))


def _checked_number(number: str | None) -> str | None:
    return call_rules.normalize(number) if number and number.strip() else None


async def _assign_phone_number(db: DbDep, voice_agent_id: str, new_phone_number_id: str | None, old_phone_number_id: str | None) -> None:
    """Keep phone_numbers.assigned_voice_agent_id in sync with voice_agents.phone_number_id.

    Inbound routing (services/phone.py's answer()) resolves an incoming
    call's org/agent entirely through this back-reference -- without it, a number can be
    assigned to an agent for outbound purposes but every inbound call to it would be silently
    dropped as unrecognized.
    """
    if old_phone_number_id and old_phone_number_id != new_phone_number_id:
        await db.update(
            "phone_numbers",
            {"id": f"eq.{old_phone_number_id}", "assigned_voice_agent_id": f"eq.{voice_agent_id}"},
            {"assigned_voice_agent_id": None},
        )
    if new_phone_number_id and new_phone_number_id != old_phone_number_id:
        await db.update(
            "phone_numbers", {"id": f"eq.{new_phone_number_id}"}, {"assigned_voice_agent_id": voice_agent_id}
        )


async def _organization_name(db: DbDep, organization_id: str) -> str:
    result = await db.select("organizations", params={"select": "name", "id": f"eq.{organization_id}"})
    return result.one("Organization").get("name") or "our team"


async def _require_compliance_ack(db: DbDep, organization_id: str) -> dict:
    """Returns the organization's calling hours, which every caller needs next."""
    result = await db.select(
        "organizations",
        params={
            "select": "ai_calling_compliance_ack_at,ai_call_hours_start,ai_call_hours_end",
            "id": f"eq.{organization_id}",
        },
    )
    row = result.first()
    if not row or not row.get("ai_calling_compliance_ack_at"):
        raise ForbiddenError(
            "Your organization must acknowledge AI calling compliance requirements first",
            code="compliance_ack_required",
        )
    return row


@router.get(
    "/compliance-status",
    response_model=ComplianceStatus,
    summary="Whether this org has acknowledged AI calling compliance requirements",
    responses=ERROR_RESPONSES,
)
async def compliance_status(profile: ProfileDep, db: DbDep) -> ComplianceStatus:
    result = await db.select(
        "organizations",
        params={
            "select": "ai_calling_compliance_ack_at",
            "id": f"eq.{profile['organization_id']}",
        },
    )
    row = result.first() or {}
    ack_at = row.get("ai_calling_compliance_ack_at")
    return ComplianceStatus(acknowledged=bool(ack_at), acknowledged_at=ack_at)


@router.post(
    "/compliance-ack",
    response_model=ComplianceStatus,
    summary="Acknowledge AI calling compliance requirements for this organization",
    description="Requires a role with full organization access. One-time, org-wide gate.",
    responses=ERROR_RESPONSES,
)
async def acknowledge_compliance(profile: ProfileDep, admin_db: AdminDbDep, _admin: AdminDep) -> ComplianceStatus:
    # organizations has no UPDATE policy for authenticated users (only SELECT) -- like the
    # users.google_* token columns, this write goes through the service-role client, gated by
    # AdminDep instead of RLS.
    result = await admin_db.update(
        "organizations",
        {"id": f"eq.{profile['organization_id']}"},
        {
            "ai_calling_compliance_ack_at": datetime.now(timezone.utc).isoformat(),
            "ai_calling_compliance_ack_by": profile["id"],
        },
    )
    row = result.one("Organization")
    return ComplianceStatus(acknowledged=True, acknowledged_at=row.get("ai_calling_compliance_ack_at"))


def _for_platform(row: dict) -> dict:
    """The agent as the platform's dashboard shows it. Calls don't use this copy: each one gets an
    assistant of its own, which also knows who is on the line (see services/phone.py)."""
    return {
        "name": row["name"],
        "system_prompt": row["system_prompt"],
        "disclosure_script": row["disclosure_script"],
        "voice_id": row.get("voice_id"),
        "tools": voice_agent_service.tools_of(row),
        "handoff_number": row.get("handoff_number"),
        "max_minutes": (row.get("script") or {}).get("max_minutes"),
    }


@router.get("", response_model=list[VoiceAgent], summary="List the voice agents you may see", description="Admins see every agent, everyone else the ones shared with them.", responses=ERROR_RESPONSES)
async def list_voice_agents(db: DbDep, profile: ReaderDep) -> list[VoiceAgent]:
    result = await db.select("voice_agents", params={"select": _AGENT_SELECT, "order": "created_at.asc,id.asc"})
    seat = await _has_ai_seat(db, profile)
    return [_agent(r, seat=seat) for r in result.rows]


@router.post(
    "",
    response_model=VoiceAgent,
    status_code=status.HTTP_201_CREATED,
    summary="Create a voice agent",
    description=(
        "Requires a role with full organization access, an AI seat, and the org's AI calling "
        "compliance acknowledgment. Share it afterwards with `PUT /voice-agents/{id}/controllers`."
    ),
    responses=ERROR_RESPONSES,
)
async def create_voice_agent(
    body: VoiceAgentCreate, db: DbDep, profile: ProfileDep, _admin: AdminDep, response: Response
) -> VoiceAgent:
    await _require_ai_seat(db, profile)
    await _require_compliance_ack(db, profile["organization_id"])
    handoff_number = _checked_number(body.handoff_number)
    negotiation = body.negotiation.model_dump(mode="json") if body.negotiation else {}
    org_name = await _organization_name(db, profile["organization_id"])

    # A template is a starting point, not a constraint: anything the request also sends wins,
    # so "start from Discovery call but with our own opening" is one request, not two.
    template = TEMPLATES_BY_KEY.get(body.template or "", {})
    persona_name = body.persona_name or template.get("persona_name", "")
    role_title = body.role_title or template.get("role_title", "")
    avatar_key = body.avatar_key or template.get("avatar_key", "")

    if body.script is not None:
        script = body.script.model_dump(mode="json")
    elif template:
        script = dict(template["script"])
    else:
        script = {}
    # Read without attribute access: the field is marked deprecated, and touching it directly
    # raises a DeprecationWarning on a perfectly valid request.
    raw_prompt = body.model_dump(include={"system_prompt"}).get("system_prompt")
    if raw_prompt and not script.get("extra"):
        # Deprecated raw-prompt path: it becomes the script's free-text notes, which the
        # compiler emits verbatim, so an existing integration's agent behaves as it did.
        script = {**script, "goal": script.get("goal") or "custom", "extra": raw_prompt}

    if body.data_access is not None:
        data_access = body.data_access.model_dump(mode="json")
    elif template:
        data_access = dict(template["data_access"])
    else:
        data_access = voice_agent_service.default_data_access()

    disclosure_script = voice_agent_service.disclosure_for(
        voice_agent_service.resolve_persona(
            name=body.name, persona_name=persona_name, role_title=role_title
        )[0],
        org_name,
    )
    system_prompt = voice_agent_service.compile_system_prompt(
        script=script,
        data_access=data_access,
        name=body.name,
        persona_name=persona_name,
        role_title=role_title,
        organization_name=org_name,
        negotiation=negotiation,
        can_transfer=bool(handoff_number),
    )
    inserted = await db.insert(
        "voice_agents",
        {
            "name": body.name,
            "persona_name": persona_name,
            "role_title": role_title,
            "avatar_key": avatar_key,
            "script": script,
            "data_access": data_access,
            "system_prompt": system_prompt,
            "direction": body.direction.value,
            "voice_id": body.voice_id,
            "phone_number_id": body.phone_number_id,
            "disclosure_script": disclosure_script,
            "negotiation": negotiation,
            "monthly_call_limit": body.monthly_call_limit,
            "handoff_number": handoff_number,
            "created_by": profile["id"],
        },
    )
    row = inserted.one("Voice agent")

    if body.phone_number_id:
        await _assign_phone_number(db, row["id"], body.phone_number_id, None)

    try:
        platform_assistant_id = await voice_platform.create_assistant(**_for_platform(row))
        updated = await db.update(
            "voice_agents", {"id": f"eq.{row['id']}"}, {"platform_assistant_id": platform_assistant_id}
        )
        row = updated.one("Voice agent")
    except NotConfiguredError:
        # The agent still exists in the CRM even if the voice platform isn't configured yet
        # (e.g. local dev without a Vapi key) -- it just can't place/receive calls until it is.
        pass

    set_etag(response, row)
    return _agent(row, seat=True)


# --- Phone numbers and calls: literal paths registered before the single-segment
# /{voice_agent_id} wildcard below, or FastAPI's first-match routing would swallow
# "/voice-agents/phone-numbers" and "/voice-agents/calls" as if they were an id. -------------


@router.get(
    "/templates",
    response_model=list[VoiceAgentTemplate],
    summary="Starter scripts a new agent can be created from",
    description="Pass a template's `key` to POST /voice-agents to start from it.",
    responses=ERROR_RESPONSES,
)
async def list_templates(
    _perm: ReaderDep,
) -> list[VoiceAgentTemplate]:
    return [VoiceAgentTemplate.model_validate(t) for t in TEMPLATES]


@router.post(
    "/script-preview",
    response_model=ScriptPreview,
    summary="Preview what a script makes an agent do, without saving it",
    description=(
        "Compiles a draft script exactly as saving it would. The walkthrough, the disclosure "
        "line and the prompt all come from the same compiler the agent is briefed with, so the "
        "builder cannot show something different from what the agent is told."
    ),
    responses=ERROR_RESPONSES,
)
async def script_preview(
    body: ScriptPreviewRequest,
    db: DbDep,
    profile: ProfileDep,
    _perm: ReaderDep,
) -> ScriptPreview:
    steps, prompt, disclosure = voice_agent_service.build_preview(
        script=body.script.model_dump(mode="json"),
        data_access=body.data_access.model_dump(mode="json"),
        name=body.name or "Your agent",
        persona_name=body.persona_name,
        role_title=body.role_title,
        negotiation=body.negotiation.model_dump(mode="json"),
        organization_name=await _organization_name(db, profile["organization_id"]),
    )
    return ScriptPreview(preview=steps, disclosure_script=disclosure, system_prompt=prompt)


def _phone_number(row: dict) -> PhoneNumber:
    return PhoneNumber.model_validate({**row, "connected": bool(row.get("platform_number_id"))})


@router.get("/phone-numbers", response_model=list[PhoneNumber], responses=ERROR_RESPONSES)
async def list_phone_numbers(db: DbDep, _perm: ReaderDep) -> list[PhoneNumber]:
    result = await db.select("phone_numbers", params={"select": "*", "order": "created_at.desc,id.desc"})
    return [_phone_number(r) for r in result.rows]


@router.post(
    "/phone-numbers",
    response_model=PhoneNumber,
    status_code=status.HTTP_201_CREATED,
    summary="Connect a Twilio number",
    description=(
        "Connects a number from your own Twilio account, so that calls to it are answered by the "
        "agent it is assigned to, and calls by that agent come from it. Sets the number's voice "
        "address at Twilio. The auth token goes on to the voice platform and is not kept here. "
        "Without credentials the server's own Twilio account is used, if it allows that. "
        "Requires a role with full organization access."
    ),
    responses=ERROR_RESPONSES,
)
async def register_phone_number(body: PhoneNumberCreate, db: DbDep, user: CurrentUserDep, _admin: AdminDep) -> PhoneNumber:
    number = call_rules.normalize(body.e164_number)
    if body.twilio_account_sid and body.twilio_auth_token:
        account, token = body.twilio_account_sid, body.twilio_auth_token.get_secret_value()
    elif settings.twilio_shared and settings.twilio_account_sid and settings.twilio_auth_token:
        account, token = settings.twilio_account_sid, settings.twilio_auth_token
    else:
        raise UnprocessableError(
            "Enter the account SID and auth token of the Twilio account this number belongs to",
            code="twilio_account_required",
        )
    # The row first: the number is unique across all workspaces, and one that is taken must not be
    # pointed anywhere.
    inserted = await db.insert(
        "phone_numbers",
        {
            "e164_number": number,
            "provider_number_sid": body.provider_number_sid,
            "created_by": user.sub,
        },
    )
    row = inserted.one("Phone number")
    try:
        platform_id = await voice_platform.connect_number(
            e164_number=number, account_sid=account, auth_token=token
        )
    except APIError:
        await db.delete("phone_numbers", {"id": f"eq.{row['id']}"})
        raise
    updated = await db.update(
        "phone_numbers", {"id": f"eq.{row['id']}"}, {"platform_number_id": platform_id}
    )
    return _phone_number(updated.one("Phone number"))


@router.delete(
    "/phone-numbers/{phone_number_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Release a registered phone number",
    description=(
        "Requires a role with full organization access. Refused with 409 while an agent is "
        "still assigned this number -- unassign it from the agent first, so releasing a number "
        "can never silently break inbound routing."
    ),
    responses=ERROR_RESPONSES,
)
async def delete_phone_number(phone_number_id: str, db: DbDep, _admin: AdminDep) -> Response:
    existing = await db.select(
        "phone_numbers",
        params={"select": "id,assigned_voice_agent_id", "id": f"eq.{phone_number_id}"},
    )
    row = existing.one("Phone number")
    if row.get("assigned_voice_agent_id"):
        raise ConflictError(
            "This number is assigned to a voice agent; unassign it from the agent first."
        )

    deleted = await db.delete("phone_numbers", {"id": f"eq.{phone_number_id}"})
    if deleted.first() is None:
        raise ForbiddenError("You do not have permission to delete this phone number")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/calls", response_model=Page[CallSummary], summary="List call history", responses=ERROR_RESPONSES)
async def list_calls(
    db: DbDep,
    page: PageParamsDep,
    profile: ReaderDep,
    voice_agent_id: Annotated[str | None, Query(description="Restrict to one voice agent.")] = None,
    lead_id: Annotated[str | None, Query(description="Restrict to calls about one lead.")] = None,
    contact_id: Annotated[str | None, Query(description="Restrict to calls with one contact.")] = None,
    call_status: Annotated[CallStatus | None, Query(alias="status")] = None,
    direction: Annotated[CallDirection | None, Query()] = None,
    day: Annotated[date | None, Query(description="Calls of one day, in your own time zone.")] = None,
    days: Annotated[
        int | None, Query(ge=1, le=90, description="Calls of the last days, today included.")
    ] = None,
) -> Page[CallSummary]:
    params: dict[str, str] = {
        "select": "id,voice_agent_id,contact_id,lead_id,direction,status,to_number,from_number,started_at,ended_at,duration_seconds,outcome,created_at",
        "order": "created_at.desc,id.desc",
        "limit": str(page.limit),
        "offset": str(page.offset),
    }
    if voice_agent_id:
        params["voice_agent_id"] = f"eq.{voice_agent_id}"
    if lead_id:
        params["lead_id"] = f"eq.{lead_id}"
    if contact_id:
        params["contact_id"] = f"eq.{contact_id}"
    if call_status:
        params["status"] = f"eq.{call_status.value}"
    if direction:
        params["direction"] = f"eq.{direction.value}"
    tz, _ = zone_for(profile)
    if day:
        start, end = day_bounds(day, tz)
        params["and"] = f"(created_at.gte.{start.isoformat()},created_at.lt.{end.isoformat()})"
    elif days:
        params["created_at"] = f"gte.{_first_moment(days, tz).isoformat()}"

    result = await db.select("calls", params=params, count=True)
    return Page.build([CallSummary.model_validate(r) for r in result.rows], page, result.count)


#: How many calls the activity looks at. PostgREST hands out a thousand at a time.
_ACTIVITY_PAGE = 1000
_ACTIVITY_PAGES = 20


def _first_moment(days: int, tz) -> datetime:
    today = datetime.now(tz).date()
    return day_bounds(today - timedelta(days=days - 1), tz)[0]


@router.get(
    "/calls/activity",
    response_model=CallActivity,
    summary="How the calls went, by day, hour, agent and result",
    description=(
        "Counts the calls you may see. Days and hours are in your own time zone. The filters of "
        "`GET /voice-agents/calls` lead to the calls behind each number."
    ),
    responses=ERROR_RESPONSES,
)
async def get_call_activity(
    db: DbDep,
    profile: ReaderDep,
    days: Annotated[int, Query(ge=1, le=90, description="How many days, today included.")] = 30,
) -> CallActivity:
    tz, tz_name = zone_for(profile)
    start = _first_moment(days, tz)
    before = _first_moment(days * 2, tz)

    rows: list[dict] = []
    complete = False
    for number in range(_ACTIVITY_PAGES):
        result = await db.select(
            "calls",
            params={
                "select": "voice_agent_id,direction,status,duration_seconds,created_at",
                "created_at": f"gte.{start.isoformat()}",
                "order": "created_at.desc,id.desc",
                "limit": str(_ACTIVITY_PAGE),
                "offset": str(number * _ACTIVITY_PAGE),
            },
        )
        rows.extend(result.rows)
        if len(result.rows) < _ACTIVITY_PAGE:
            complete = True
            break
    earlier = await db.select(
        "calls",
        params={
            "select": "id",
            "and": f"(created_at.gte.{before.isoformat()},created_at.lt.{start.isoformat()})",
            "limit": "1",
        },
        count=True,
    )

    first = start.date()
    by_day = {first + timedelta(days=n): CallDay(date=first + timedelta(days=n)) for n in range(days)}
    by_status: Counter[str] = Counter()
    by_hour: dict[tuple[int, int], CallHour] = {}
    by_agent: dict[str, AgentActivity] = {}
    talked = 0
    for row in rows:
        at = datetime.fromisoformat(str(row["created_at"])).astimezone(tz)
        done = row["status"] == CallStatus.COMPLETED.value
        seconds = int(row.get("duration_seconds") or 0)
        by_status[row["status"]] += 1
        talked += seconds
        if (counted := by_day.get(at.date())) is not None:
            if row["direction"] == CallDirection.INBOUND.value:
                counted.inbound += 1
            else:
                counted.outbound += 1
        slot = by_hour.setdefault(
            (at.weekday(), at.hour), CallHour(weekday=at.weekday(), hour=at.hour)
        )
        slot.calls += 1
        slot.completed += done
        agent = by_agent.setdefault(
            row["voice_agent_id"], AgentActivity(voice_agent_id=row["voice_agent_id"])
        )
        agent.calls += 1
        agent.completed += done
        agent.talk_seconds += seconds

    return CallActivity(
        days=days,
        total=len(rows),
        total_before=earlier.count if earlier.count is not None else len(earlier.rows),
        talk_seconds=talked,
        by_day=list(by_day.values()),
        by_status=by_status,
        by_hour=[by_hour[key] for key in sorted(by_hour)],
        by_agent=sorted(by_agent.values(), key=lambda one: -one.calls),
        complete=complete,
        timezone=tz_name,
    )


@router.get("/calls/{call_id}", response_model=Call, summary="Get full call detail, including transcript", responses=ERROR_RESPONSES)
async def get_call(call_id: str, db: DbDep, _perm: ReaderDep) -> Call:
    result = await db.select("calls", params={"select": "*", "id": f"eq.{call_id}"})
    call = result.one("Call")
    offers = await db.select(
        "call_offers",
        params={"select": "*", "call_id": f"eq.{call_id}", "order": "created_at.asc,id.asc", "limit": "100"},
    )
    return Call.model_validate({**call, "offers": offers.rows})


@router.get("/{voice_agent_id}", response_model=VoiceAgent, summary="Get a voice agent", responses=ERROR_RESPONSES)
async def get_voice_agent(
    voice_agent_id: str, db: DbDep, response: Response, profile: ReaderDep
) -> VoiceAgent:
    return await _read_agent(db, profile, voice_agent_id, response)


@router.patch(
    "/{voice_agent_id}",
    response_model=VoiceAgent,
    summary="Update a voice agent",
    description=(
        "For the people it is shared with, if they have an AI seat, and for admins. Its number, "
        "prices, limit and handoff number are for admins only, who need no AI seat for them."
    ),
    responses=ERROR_RESPONSES,
)
async def update_voice_agent(
    voice_agent_id: str,
    body: VoiceAgentUpdate,
    db: DbDep,
    profile: ProfileDep,
    response: Response,
    if_match: IfMatchDep,
) -> VoiceAgent:
    changes = VoiceAgentUpdate.model_validate(body.changes()).model_dump(exclude_unset=True, mode="json")
    if not changes:
        return await _read_agent(db, profile, voice_agent_id, response)
    if _ADMIN_ONLY & changes.keys() and not is_full_access(profile):
        raise ForbiddenError(
            "Only an admin may change an agent's number, prices, limit or the number it hands over to"
        )
    if changes.keys() - _ADMIN_ONLY:
        await _controlled_agent(db, profile, voice_agent_id)
    if "handoff_number" in changes:
        changes["handoff_number"] = _checked_number(changes["handoff_number"])
    if "negotiation" in changes and changes["negotiation"] is None:
        changes["negotiation"] = {}

    # Anything that feeds the prompt means recompiling it, and the prompt is never taken from
    # the request: `system_prompt` here is the deprecated raw-text alias for the script's notes.
    raw_prompt = changes.pop("system_prompt", None)
    if raw_prompt:
        script = changes.get("script")
        if script is None:
            current = await db.select(
                "voice_agents", params={"select": "script", "id": f"eq.{voice_agent_id}"}
            )
            script = dict(current.one("Voice agent").get("script") or {})
        changes["script"] = {**script, "goal": script.get("goal") or "custom", "extra": raw_prompt}

    if any(
        k in changes
        for k in ("script", "data_access", "name", "persona_name", "role_title", "negotiation", "handoff_number")
    ):
        before = await db.select(
            "voice_agents",
            params={"select": "name,persona_name,role_title,script,data_access,negotiation,handoff_number", "id": f"eq.{voice_agent_id}"},
        )
        merged = {**before.one("Voice agent"), **changes}
        org_name = await _organization_name(db, profile["organization_id"])
        changes["system_prompt"] = voice_agent_service.compile_system_prompt(
            script=merged.get("script"),
            data_access=merged.get("data_access"),
            name=merged.get("name") or "",
            persona_name=merged.get("persona_name"),
            role_title=merged.get("role_title"),
            organization_name=org_name,
            negotiation=merged.get("negotiation"),
            can_transfer=bool(merged.get("handoff_number")),
        )
        if "persona_name" in changes or "name" in changes:
            # The caller hears this name on every call, so renaming the persona has to move the
            # disclosure with it rather than leaving it introducing someone who no longer exists.
            changes["disclosure_script"] = voice_agent_service.disclosure_for(
                voice_agent_service.resolve_persona(
                    name=merged.get("name") or "",
                    persona_name=merged.get("persona_name"),
                    role_title=merged.get("role_title"),
                )[0],
                org_name,
            )

    old_phone_number_id = None
    if "phone_number_id" in changes:
        existing = await db.select("voice_agents", params={"select": "phone_number_id", "id": f"eq.{voice_agent_id}"})
        old_phone_number_id = existing.one("Voice agent").get("phone_number_id")

    row = await update_guarded(
        db,
        "voice_agents",
        record_id=voice_agent_id,
        changes=changes,
        if_match=if_match,
        what="Voice agent",
        select=_AGENT_SELECT,
    )

    if "phone_number_id" in changes:
        await _assign_phone_number(db, voice_agent_id, changes["phone_number_id"], old_phone_number_id)

    if any(k in changes for k in ("name", "system_prompt", "voice_id", "data_access")) and row.get(
        "platform_assistant_id"
    ):
        await voice_platform.update_assistant(row["platform_assistant_id"], **_for_platform(row))

    set_etag(response, row)
    return _agent(row, seat=await _has_ai_seat(db, profile))


@router.put(
    "/{voice_agent_id}/controllers",
    response_model=VoiceAgent,
    summary="Choose who controls a voice agent",
    description=(
        "Replaces the people this agent is shared with. They see it and its calls, and with an AI "
        "seat they change its script and call with it. Admins always can. Requires a role with "
        "full organization access."
    ),
    responses=ERROR_RESPONSES,
)
async def share_voice_agent(
    voice_agent_id: str, body: ControllersUpdate, db: DbDep, admin: AdminDep, response: Response
) -> VoiceAgent:
    agent = await db.select("voice_agents", params={"select": "id", "id": f"eq.{voice_agent_id}"})
    agent.one("Voice agent")
    current = await db.select(
        "voice_agent_controllers",
        params={"select": "user_id", "voice_agent_id": f"eq.{voice_agent_id}"},
    )
    before, after = {row["user_id"] for row in current.rows}, set(body.user_ids)
    # Added first: if one of them is refused, nobody has lost anything.
    if added := sorted(after - before):
        await db.insert(
            "voice_agent_controllers",
            [
                {"voice_agent_id": voice_agent_id, "user_id": user_id, "added_by": admin["id"]}
                for user_id in added
            ],
        )
    if removed := sorted(before - after):
        await db.delete(
            "voice_agent_controllers",
            {"voice_agent_id": f"eq.{voice_agent_id}", "user_id": f"in.({','.join(removed)})"},
        )
    return await _read_agent(db, admin, voice_agent_id, response)


@router.delete(
    "/{voice_agent_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a voice agent",
    description="Requires a role with full organization access. Blocked while a call is in progress.",
    responses=ERROR_RESPONSES,
)
async def delete_voice_agent(
    voice_agent_id: str,
    db: DbDep,
    profile: ProfileDep,
    if_match: IfMatchDep,
    _admin: AdminDep,
) -> Response:
    await soft_delete_guarded(db, "voice_agents", record_id=voice_agent_id, if_match=if_match, what="Voice agent")
    # Its number is free for another agent, and until then nobody answers it.
    await db.update(
        "phone_numbers", {"assigned_voice_agent_id": f"eq.{voice_agent_id}"}, {"assigned_voice_agent_id": None}
    )
    # The agent is soft-deleted, so its documents do not cascade away -- but nothing can reach
    # them again either, and leaving their embedded text sitting in the vector store is a
    # retention problem rather than a feature. Best-effort: a Qdrant outage must not block the
    # delete, and the points are unreachable regardless (search is scoped to org + agent id,
    # and a recreated agent gets a new id).
    await knowledge_base.remove_agent(
        organization_id=profile["organization_id"], voice_agent_id=voice_agent_id
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Documents ------------------------------------------------------------------


@router.get("/{voice_agent_id}/documents", response_model=list[VoiceAgentDocument], responses=ERROR_RESPONSES)
async def list_documents(
    voice_agent_id: str, db: DbDep, _perm: ReaderDep
) -> list[VoiceAgentDocument]:
    result = await db.select(
        "voice_agent_documents",
        params={"select": "*", "voice_agent_id": f"eq.{voice_agent_id}", "order": "created_at.desc,id.desc"},
    )
    documents = [VoiceAgentDocument.model_validate(r) for r in result.rows]
    for document in documents:
        document.file_url = (
            await storage.signed_url(
                bucket=settings.voice_kb_bucket,
                path=document.file_url,
                filename=document.filename,
            )
            or ""
        )
    return documents


@router.post(
    "/{voice_agent_id}/documents",
    response_model=VoiceAgentDocument,
    status_code=status.HTTP_201_CREATED,
    summary="Upload a knowledge-base document (pricing sheet, FAQ, script)",
    responses=ERROR_RESPONSES,
)
async def upload_document(
    voice_agent_id: str,
    db: DbDep,
    admin_db: AdminDbDep,
    user: CurrentUserDep,
    profile: ProfileDep,
    file: Annotated[UploadFile, File(description="Pricing sheet, FAQ, or script.")],
) -> VoiceAgentDocument:
    await _controlled_agent(db, profile, voice_agent_id)
    data = await file.read()
    file_url = await voice_agent_service.upload_document(
        voice_agent_id=voice_agent_id,
        filename=file.filename or "document",
        content_type=file.content_type,
        data=data,
    )
    result = await db.insert(
        "voice_agent_documents",
        {
            "voice_agent_id": voice_agent_id,
            "filename": file.filename or "document",
            "file_url": file_url,
            "content_type": file.content_type,
            "uploaded_by": user.sub,
        },
    )
    document = VoiceAgentDocument.model_validate(result.one("Document"))

    # Index it so the agent can actually use it mid-call. Failure here is recorded on the row
    # (`index_error`) and retried by the worker's reindex pass -- it never fails the upload,
    # because the file is already stored and rejecting it would lose the user's work over a
    # transient embedding-API outage. `indexed_at` on the response tells the UI which it was.
    if settings.ai_configured:
        try:
            chunks, usage = await knowledge_base.index_document(
                admin_db,
                organization_id=profile["organization_id"],
                voice_agent_id=voice_agent_id,
                document_id=document.id,
                filename=document.filename,
                data=data,
            )
            document.chunk_count = chunks
            document.indexed_at = datetime.now(timezone.utc)
            await ai_budget.record(
                admin_db,
                organization_id=profile["organization_id"],
                usage=usage,
                user_id=user.sub,
            )
        except Exception as exc:
            document.index_error = str(exc)[:500]

    document.file_url = (
        await storage.signed_url(
            bucket=settings.voice_kb_bucket, path=file_url, filename=document.filename
        )
        or ""
    )
    return document


@router.delete("/{voice_agent_id}/documents/{document_id}", status_code=status.HTTP_204_NO_CONTENT, responses=ERROR_RESPONSES)
async def delete_document(
    voice_agent_id: str,
    document_id: str,
    db: DbDep,
    profile: ProfileDep,
) -> Response:
    await _controlled_agent(db, profile, voice_agent_id)
    deleted = await db.delete("voice_agent_documents", {"id": f"eq.{document_id}", "voice_agent_id": f"eq.{voice_agent_id}"})
    if deleted.first() is None:
        raise ForbiddenError("You do not have permission to delete this document")
    # Postgres is the record and Qdrant is a derived index, so the row goes first and the points
    # follow. remove_document swallows its own failures -- an unreachable vector store must not
    # leave the user unable to delete a document.
    await knowledge_base.remove_document(
        organization_id=profile["organization_id"], document_id=document_id
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Outbound calls (nested under a specific agent, no ordering conflict) ------------------


@router.post(
    "/{voice_agent_id}/calls",
    response_model=CallSummary,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Place an outbound call",
    description=(
        "For the people who control this agent. Blocked (still logged, as `no_consent_blocked`) "
        "if the contact has not consented to AI calls. Refused with `consent_source_missing` when "
        "nobody noted how they consented, with `outside_calling_hours` or `unknown_timezone` by "
        "the time of day where the contact is, and with `call_limit_reached` when the month's "
        "calls are used up."
    ),
    responses=ERROR_RESPONSES,
)
async def place_outbound_call(
    voice_agent_id: str,
    body: OutboundCallRequest,
    db: DbDep,
    admin_db: AdminDbDep,
    profile: ProfileDep,
) -> CallSummary:
    agent = await _controlled_agent(db, profile, voice_agent_id)
    # Read with the caller's own rights: a contact or lead they can't see can't be called, and one
    # of another organization never gets onto a call.
    contact_result = await db.select(
        "contacts", params={"select": "*,companies(name)", "id": f"eq.{body.contact_id}"}
    )
    contact = contact_result.one("Contact")
    if body.lead_id:
        lead_check = await db.select("leads", params={"select": "id", "id": f"eq.{body.lead_id}"})
        if lead_check.first() is None:
            raise ForbiddenError("This lead is not visible to your organization")
    call = await phone.place(
        admin_db,
        agent=agent,
        contact=contact,
        lead_id=body.lead_id,
        note=body.context_note,
        initiated_by=profile["id"],
    )
    return CallSummary.model_validate(call)


# --- Lists: people an agent calls one after another ----------------------------------------


@router.post(
    "/{voice_agent_id}/call-list",
    response_model=CallListResult,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Have an agent call several contacts, one after another",
    description=(
        "For the people who control this agent. Contacts without a phone number, or without a "
        "noted consent to AI calls, are left out and named in the answer. The others are called "
        "within the calling hours where they are, a few at a time, and up to three times if "
        "nobody answers."
    ),
    responses=ERROR_RESPONSES,
)
async def create_call_list(
    voice_agent_id: str, body: CallListCreate, db: DbDep, admin_db: AdminDbDep, profile: ProfileDep
) -> CallListResult:
    await _controlled_agent(db, profile, voice_agent_id)
    await _require_compliance_ack(db, profile["organization_id"])
    ids = ",".join(dict.fromkeys(body.contact_ids))
    contacts = await db.select(
        "contacts",
        params={
            "select": "id,full_name,phone,ai_call_consent,ai_call_consent_source",
            "id": f"in.({ids})",
        },
    )
    leads = await db.select(
        "leads",
        params={
            "select": "id,primary_contact_id",
            "primary_contact_id": f"in.({ids})",
            "order": "updated_at.asc,id.asc",
        },
    )
    lead_of = {row["primary_contact_id"]: row["id"] for row in leads.rows}
    added, skipped = 0, []
    for contact in contacts.rows:
        reason = None
        if not contact.get("phone"):
            reason = "No phone number"
        elif not contact.get("ai_call_consent"):
            reason = "Has not agreed to AI calls"
        elif not contact.get("ai_call_consent_source"):
            reason = "Nobody noted how they agreed to AI calls"
        elif not await phone.enqueue(
            admin_db,
            agent_id=voice_agent_id,
            contact_id=contact["id"],
            lead_id=lead_of.get(contact["id"]),
            reason="list",
            note=body.note,
            due_at=body.start_at,
            created_by=profile["id"],
        ):
            reason = "Is waiting for a call already"
        if reason:
            skipped.append(
                {"contact_id": contact["id"], "full_name": contact.get("full_name") or "", "reason": reason}
            )
        else:
            added += 1
    return CallListResult(added=added, skipped=skipped)


@router.get(
    "/{voice_agent_id}/call-list",
    response_model=Page[WaitingCall],
    summary="Who an agent is going to call, and what became of the others",
    responses=ERROR_RESPONSES,
)
async def read_call_list(
    voice_agent_id: str,
    db: DbDep,
    page: PageParamsDep,
    _perm: ReaderDep,
    waiting: Annotated[bool, Query(description="Only those who are still to be called.")] = False,
) -> Page[WaitingCall]:
    params = {
        "select": "*,contacts(full_name)",
        "voice_agent_id": f"eq.{voice_agent_id}",
        "order": "due_at.asc,id.asc" if waiting else "updated_at.desc,id.desc",
        "limit": str(page.limit),
        "offset": str(page.offset),
    }
    if waiting:
        params["status"] = "in.(waiting,calling)"
    result = await db.select("call_queue", params=params, count=True)
    rows = [
        WaitingCall.model_validate(
            {**row, "contact_name": (row.get("contacts") or {}).get("full_name") or ""}
        )
        for row in result.rows
    ]
    return Page.build(rows, page, result.count)


@router.delete(
    "/{voice_agent_id}/call-list",
    response_model=CancelledCalls,
    summary="Take people off an agent's list",
    description="Everyone who is still waiting, or one of them. Calls under way go on.",
    responses=ERROR_RESPONSES,
)
async def cancel_call_list(
    voice_agent_id: str,
    db: DbDep,
    admin_db: AdminDbDep,
    profile: ProfileDep,
    entry_id: Annotated[str | None, Query(description="Only this one.")] = None,
) -> CancelledCalls:
    agent = await _controlled_agent(db, profile, voice_agent_id)
    params = {
        "voice_agent_id": f"eq.{agent['id']}",
        "organization_id": f"eq.{profile['organization_id']}",
        "status": "eq.waiting",
    }
    if entry_id:
        params["id"] = f"eq.{entry_id}"
    result = await admin_db.update("call_queue", params, {"status": "cancelled"})
    return CancelledCalls(cancelled=len(result.rows))
