"""Voice agent, phone number, document and call schemas.

See supabase/migrations/20260906000000_voice_agents.sql. Row visibility for `calls` is RLS's
job (own the lead, control the agent, or be an admin); these schemas only shape the payloads.
"""

from __future__ import annotations

from datetime import date as date_type
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any, Literal

from dracara_ai.voice_script import GOALS, LEAD_FIELDS, TONES, TOOL_BRIEFS
from pydantic import Field, SecretStr, field_validator, model_validator

from app.domain.enums import CallDirection, CallStatus, VoiceAgentDirection
from app.schemas.common import APIModel, PatchModel, StrictAPIModel

#: The script vocabulary is the compiler's (packages/ai), not a second copy of it: a goal or
#: tone the compiler does not know would compile to a silent fallback, and a tool or field name
#: it does not know would be stored and then ignored.
ScriptGoal = Literal[tuple(GOALS)]  # type: ignore[valid-type]
ScriptTone = Literal[tuple(TONES)]  # type: ignore[valid-type]
ToolName = Literal[tuple(TOOL_BRIEFS)]  # type: ignore[valid-type]
LeadFieldName = Literal[tuple(LEAD_FIELDS)]  # type: ignore[valid-type]


class ScriptQuestion(StrictAPIModel):
    ask: str = Field(min_length=1, max_length=400, description="The question, in plain words.")
    why: str = Field(default="", max_length=400, description="Why it is being asked; shapes how the agent follows up.")
    required: bool = Field(default=False, description="The agent must not end the call without an answer.")


class ScriptObjection(StrictAPIModel):
    objection: str = Field(min_length=1, max_length=400, description="What the caller says.")
    response: str = Field(min_length=1, max_length=800, description="How the agent should answer it.")


class VoiceScript(StrictAPIModel):
    """What the agent is for and how it should run the call.

    This is the source of truth for an agent's behaviour; ``system_prompt`` is compiled from it
    (see ``dracara_ai.voice_script``). Every list is capped, because all of it ends up in one
    prompt on the critical path of a live phone call.
    """

    goal: ScriptGoal = "qualify"
    tone: ScriptTone = "warm"
    opening: str = Field(default="", max_length=1000, description="What to say after the recording disclosure.")
    talking_points: list[str] = Field(default_factory=list, max_length=20)
    questions: list[ScriptQuestion] = Field(default_factory=list, max_length=20)
    objections: list[ScriptObjection] = Field(default_factory=list, max_length=20)
    must: list[str] = Field(default_factory=list, max_length=20, description="Always do these.")
    never: list[str] = Field(default_factory=list, max_length=20, description="Never do these.")
    closing: str = Field(default="", max_length=1000)
    handoff: str = Field(default="", max_length=1000, description="When to hand the call to a person.")
    extra: str = Field(default="", max_length=8000, description="Anything else, in free text.")
    max_minutes: int | None = Field(default=None, ge=1, le=120)

    @field_validator("talking_points", "must", "never", mode="after")
    @classmethod
    def _bounded_lines(cls, lines: list[str]) -> list[str]:
        cleaned = [" ".join(line.split()) for line in lines]
        kept = [line for line in cleaned if line]
        for line in kept:
            if len(line) > 500:
                raise ValueError("each line may be at most 500 characters")
        return kept


class VoiceAgentDataAccess(StrictAPIModel):
    """What this agent may use mid-call.

    Enforced server-side in ``app/services/voice_tools.py``, not only here and not only in the
    declarations sent to the platform -- a tool call can arrive for a tool that was never
    declared, so the dispatcher is the gate that counts.
    """

    tools: dict[ToolName, bool] = Field(
        default_factory=dict, description="Mid-call capabilities. Anything omitted is off."
    )
    lead_fields: list[LeadFieldName] = Field(
        default_factory=list,
        max_length=len(LEAD_FIELDS),
        description="The only lead fields get_lead_context will return.",
    )


class PriceItem(StrictAPIModel):
    name: str = Field(min_length=1, max_length=120)
    list_price: Decimal = Field(gt=0, lt=1_000_000_000_000, decimal_places=2)
    lowest_price: Decimal = Field(
        gt=0,
        lt=1_000_000_000_000,
        decimal_places=2,
        description="The agent never goes below this, and is never told it.",
    )
    includes: str = Field(default="", max_length=300, description="What they get for it.")

    @model_validator(mode="after")
    def _lowest_is_lowest(self) -> "PriceItem":
        if self.lowest_price > self.list_price:
            raise ValueError("the lowest price can't be above the list price")
        return self


class NegotiationRules(StrictAPIModel):
    """What this agent may negotiate. Applied by app/services/negotiation.py, not by the model."""

    enabled: bool = False
    currency: str = Field(default="USD", pattern=r"^[A-Z]{3}$")
    items: list[PriceItem] = Field(default_factory=list, max_length=20)
    quote_discount_percent: int = Field(
        default=0,
        ge=0,
        le=50,
        description="How far it may go below the price already quoted on the lead's deal.",
    )
    may_give: list[Annotated[str, Field(min_length=1, max_length=200)]] = Field(
        default_factory=list, max_length=10, description="Offered instead of a lower price."
    )
    may_ask: list[Annotated[str, Field(min_length=1, max_length=200)]] = Field(
        default_factory=list, max_length=10, description="Asked for in return for a lower price."
    )

    @model_validator(mode="after")
    def _something_to_negotiate(self) -> "NegotiationRules":
        names = [item.name.strip().lower() for item in self.items]
        if len(set(names)) != len(names):
            raise ValueError("two items have the same name")
        if self.enabled and not self.items and not self.quote_discount_percent:
            raise ValueError("add an item with its prices, or a discount on quoted deals")
        return self


class Controller(APIModel):
    """Someone an admin shared the agent with."""

    id: str
    full_name: str = ""
    avatar_url: str | None = None
    has_ai_seat: bool = Field(
        default=False, description="Without one they see the agent, but can't control it."
    )


class ScriptPreviewStep(APIModel):
    label: str
    detail: str
    kind: Literal["says", "asks", "does", "guardrail"]


class VoiceAgentTemplate(APIModel):
    key: str
    name: str
    summary: str
    persona_name: str
    role_title: str
    avatar_key: str
    script: VoiceScript
    data_access: VoiceAgentDataAccess


class VoiceAgent(APIModel):
    id: str
    name: str = Field(description="Internal label in the CRM, e.g. 'Inbound receptionist'.")
    persona_name: str = Field(default="", description="The name the agent gives on the call.")
    role_title: str = Field(default="", description="The job title it introduces itself with.")
    avatar_key: str = Field(default="", description="Which illustrated avatar to show.")

    @field_validator("persona_name", "role_title", "avatar_key", mode="before")
    @classmethod
    def _null_is_unset(cls, value: Any) -> Any:
        """These columns are nullable, and every agent created before they existed holds NULL.
        A field default only applies when the key is *absent*, so without this an explicit null
        from PostgREST fails validation and the whole list 500s -- which is exactly what it did
        the first time this shipped against a real database."""
        return "" if value is None else value
    script: VoiceScript = Field(default_factory=VoiceScript)
    data_access: VoiceAgentDataAccess = Field(default_factory=VoiceAgentDataAccess)
    system_prompt: str = Field(
        description="Compiled from `script`. Read-only: sending it is ignored.",
    )
    direction: VoiceAgentDirection
    voice_id: str | None = None
    platform: str
    platform_assistant_id: str | None = None
    phone_number_id: str | None = None
    disclosure_script: str
    is_active: bool = True
    negotiation: NegotiationRules = Field(default_factory=NegotiationRules)
    monthly_call_limit: int | None = Field(
        default=None, description="Calls a month, incoming and outgoing together. Null: no limit."
    )
    handoff_number: str | None = Field(
        default=None, description="A person's phone, for callers who ask for one."
    )
    controllers: list[Controller] = Field(default_factory=list)
    can_control: bool = Field(
        default=False, description="Whether the caller may change this agent and call with it."
    )
    created_at: datetime | None = None
    updated_at: datetime | None = None
    version: int = Field(
        default=1,
        description="Monotonic row version. Returned as an ETag; send it back via If-Match.",
    )


class VoiceAgentCreate(StrictAPIModel):
    name: str = Field(min_length=1, max_length=200)
    persona_name: str = Field(default="", max_length=80)
    role_title: str = Field(default="", max_length=120)
    avatar_key: str = Field(default="", max_length=40)
    template: str | None = Field(
        default=None,
        description="Start from a shipped template (see GET /voice-agents/templates). Anything "
        "else sent here overrides that template's value.",
    )
    script: VoiceScript | None = None
    data_access: VoiceAgentDataAccess | None = None
    direction: VoiceAgentDirection = VoiceAgentDirection.OUTBOUND
    voice_id: str | None = Field(default=None, max_length=200)
    phone_number_id: str | None = None
    negotiation: NegotiationRules | None = None
    monthly_call_limit: int | None = Field(default=None, ge=0, le=1_000_000)
    handoff_number: str | None = Field(default=None, max_length=32)
    system_prompt: str | None = Field(
        default=None,
        max_length=8_000,
        deprecated=True,
        description="Deprecated: raw prompt text. Kept so existing integrations keep working; "
        "it is stored as the script's free-text notes and compiled like everything else.",
    )


class VoiceAgentUpdate(PatchModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    persona_name: str | None = Field(default=None, max_length=80)
    role_title: str | None = Field(default=None, max_length=120)
    avatar_key: str | None = Field(default=None, max_length=40)
    script: VoiceScript | None = None
    data_access: VoiceAgentDataAccess | None = None
    direction: VoiceAgentDirection | None = None
    voice_id: str | None = Field(default=None, max_length=200)
    phone_number_id: str | None = None
    is_active: bool | None = None
    negotiation: NegotiationRules | None = Field(default=None, description="Admins only.")
    monthly_call_limit: int | None = Field(
        default=None, ge=0, le=1_000_000, description="Admins only. Null: no limit."
    )
    handoff_number: str | None = Field(default=None, max_length=32, description="Admins only.")
    system_prompt: str | None = Field(
        default=None, max_length=8_000, deprecated=True, description="Deprecated; see VoiceAgentCreate."
    )


class PhoneNumber(APIModel):
    id: str
    e164_number: str
    provider: str
    provider_number_sid: str | None = None
    assigned_voice_agent_id: str | None = None
    connected: bool = Field(
        default=False, description="Whether calls to this number reach the agents here."
    )
    created_at: datetime | None = None


class PhoneNumberCreate(StrictAPIModel):
    e164_number: str = Field(min_length=1, max_length=32, description="Already-owned Twilio number, e.g. +14155550100.")
    provider_number_sid: str | None = Field(default=None, max_length=64)
    twilio_account_sid: str | None = Field(default=None, pattern=r"^AC[0-9a-fA-F]{32}$")
    twilio_auth_token: SecretStr | None = Field(
        default=None,
        max_length=64,
        description="Passed on to the voice platform, which needs it to use the number. Not kept.",
    )

    @model_validator(mode="after")
    def _both_or_none(self) -> "PhoneNumberCreate":
        if bool(self.twilio_account_sid) != bool(self.twilio_auth_token):
            raise ValueError("the account SID and the auth token belong together")
        return self


class VoiceAgentDocument(APIModel):
    id: str
    filename: str
    file_url: str
    content_type: str | None = None
    created_at: datetime | None = None

    # Knowledge-base indexing state. A document is stored whether or not it indexes, so the UI
    # needs to distinguish "uploaded and searchable by the agent" from "uploaded only".
    indexed_at: datetime | None = Field(
        default=None, description="When this document was last indexed for agent retrieval"
    )
    chunk_count: int | None = Field(
        default=None, description="Passages indexed. Null or 0 means the agent cannot cite it yet"
    )
    index_error: str | None = Field(
        default=None,
        description="Why indexing failed, if it did. The worker retries these automatically.",
    )


class CallSummary(APIModel):
    """List-view projection -- no transcript, to keep the call log page light."""

    id: str
    voice_agent_id: str
    contact_id: str | None = None
    lead_id: str | None = None
    direction: CallDirection
    status: CallStatus
    to_number: str
    from_number: str
    started_at: datetime | None = None
    ended_at: datetime | None = None
    duration_seconds: int | None = None
    outcome: str | None = None
    created_at: datetime | None = None


class CallDay(APIModel):
    date: date_type
    inbound: int = 0
    outbound: int = 0


class CallHour(APIModel):
    """How the calls of one hour of the week went. Only hours with calls are listed."""

    weekday: int = Field(ge=0, le=6, description="0 is Monday.")
    hour: int = Field(ge=0, le=23)
    calls: int = 0
    completed: int = 0


class AgentActivity(APIModel):
    voice_agent_id: str
    calls: int = 0
    completed: int = 0
    talk_seconds: int = 0


class CallActivity(APIModel):
    """What the agents did on the phone, over the calls the caller may see."""

    days: int
    total: int = Field(description="Calls in these days.")
    total_before: int = Field(description="Calls in the same number of days before, to compare with.")
    talk_seconds: int = 0
    by_day: list[CallDay] = Field(default_factory=list, description="Every day, also those without calls.")
    by_status: dict[CallStatus, int] = Field(default_factory=dict)
    by_hour: list[CallHour] = Field(default_factory=list)
    by_agent: list[AgentActivity] = Field(default_factory=list, description="Busiest first.")
    complete: bool = Field(
        default=True, description="False when there were too many calls to look at; the oldest are then left out."
    )
    timezone: str = Field(description="The zone the days and hours are in.")


class CallOffer(APIModel):
    """One round of a negotiation."""

    item: str
    currency: str
    list_price: Decimal
    their_offer: Decimal | None = None
    our_offer: Decimal | None = None
    in_return: str | None = None
    result: Literal["countered", "agreed", "referred"]
    created_at: datetime | None = None


class Call(CallSummary):
    offers: list[CallOffer] = Field(default_factory=list, description="Oldest first.")
    recording_url: str | None = None
    transcript: str | None = None
    summary: str | None = None
    suggested_next_action: str | None = None
    content_deleted_at: datetime | None = Field(
        default=None,
        description="When recording and transcript were deleted, after the workspace's own limit.",
    )
    script_snapshot: dict[str, Any] | None = Field(
        default=None,
        description="The agent's script and data-access policy as they were when this call was "
        "placed -- the agent may have been edited since.",
    )


class OutboundCallRequest(StrictAPIModel):
    contact_id: str = Field(description="Must have ai_call_consent = true, checked at dial time.")
    lead_id: str | None = Field(default=None, description="Attached to the call for lead-timeline linkage.")
    context_note: str | None = Field(default=None, max_length=2000)


class ControllersUpdate(StrictAPIModel):
    user_ids: list[str] = Field(
        max_length=200, description="Everyone who controls this agent from now on, besides admins."
    )


class CallListCreate(StrictAPIModel):
    contact_ids: list[str] = Field(min_length=1, max_length=200)
    note: str | None = Field(
        default=None, max_length=2000, description="Why you call them. The agent is told."
    )
    start_at: datetime | None = Field(default=None, description="Not before this. Null: now.")


class CallListSkipped(APIModel):
    contact_id: str
    full_name: str
    reason: str


class CallListResult(APIModel):
    added: int
    skipped: list[CallListSkipped]


class WaitingCall(APIModel):
    id: str
    contact_id: str
    contact_name: str = ""
    lead_id: str | None = None
    reason: Literal["form", "list"]
    note: str | None = None
    status: Literal["waiting", "calling", "done", "skipped", "cancelled"]
    due_at: datetime
    attempts: int
    detail: str | None = Field(default=None, description="Why it was put off or skipped.")
    call_id: str | None = None
    created_at: datetime | None = None


class CancelledCalls(APIModel):
    cancelled: int


class TickResult(APIModel):
    ended: int
    placed: int


class ScriptPreviewRequest(StrictAPIModel):
    """A draft, as the builder currently has it -- nothing here needs to be saved first."""

    name: str = Field(default="", max_length=200)
    persona_name: str = Field(default="", max_length=80)
    role_title: str = Field(default="", max_length=120)
    script: VoiceScript = Field(default_factory=VoiceScript)
    data_access: VoiceAgentDataAccess = Field(default_factory=VoiceAgentDataAccess)
    negotiation: NegotiationRules = Field(default_factory=NegotiationRules)


class ScriptPreview(APIModel):
    """What this script makes the agent do, and the prompt it compiles to."""

    preview: list[ScriptPreviewStep] = Field(
        description="A plain-English walkthrough of the call this script produces."
    )
    disclosure_script: str = Field(description="The fixed opening line, spoken before anything else.")
    system_prompt: str = Field(description="Exactly what the AI is told, for an admin to read.")


class ComplianceStatus(APIModel):
    acknowledged: bool
    acknowledged_at: datetime | None = None
