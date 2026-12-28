"""Follow-ups: one message to a lead, drafted from what the CRM knows, for a person to send.

A single structured completion, like the pre-call brief. What it must not do is decided here and not
left to the model alone: the deal's value, stage and probability, and what colleagues noted about
budget, competitors and strategy, are never part of the input, so they cannot turn up in a message.
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from ..client import complete_json
from ..config import ai_settings
from ..prompts import FOLLOW_UP
from ..usage import UsageRecord

Channel = Literal["email", "whatsapp"]
Goal = Literal["next_step", "after_meeting", "after_proposal", "wake_up"]

GOALS: dict[str, str] = {
    "next_step": "Move things on to the next step.",
    "after_meeting": "Follow up on the last meeting or call: thank them briefly, confirm what was said.",
    "after_proposal": "Ask about the proposal they received: what is unclear, who else decides.",
    "wake_up": "They have gone quiet. Make it easy to answer, also with a no.",
}

#: What of the lead's intelligence may shape a message. A list of what is allowed and not of what is
#: forbidden, so that a column somebody adds later stays out until it is put here.
SHARED = ("pain_points", "tech_stack", "objections_raised", "comm_preference")


class FollowUp(BaseModel):
    subject: str = ""
    body: str
    resting_on: list[str] = Field(default_factory=list)
    ask_first: list[str] = Field(default_factory=list)


class FollowUpInput(BaseModel):
    """Facts the caller gathered through the user's own RLS-scoped client."""

    channel: Channel = "email"
    goal: Goal = "next_step"
    #: What the rep wants it to say, in their own words.
    wish: str = ""
    company_name: str
    contact_name: str | None = None
    contact_role: str | None = None
    project_type: str | None = None
    rep_name: str | None = None
    rep_company: str | None = None
    #: Days since somebody last spoke or wrote to them. None if nobody ever did.
    days_quiet: int | None = None
    intelligence: dict[str, Any] = Field(default_factory=dict)
    recent_activity: list[str] = Field(default_factory=list)


def _render(data: FollowUpInput) -> str:
    quiet = "nobody has written to them yet" if data.days_quiet is None else f"{data.days_quiet} days ago"
    lines = [
        f"Channel: {data.channel}",
        f"Goal: {GOALS[data.goal]}",
        f"Company: {data.company_name}",
        f"To: {data.contact_name or 'name unknown'}" + (f" ({data.contact_role})" if data.contact_role else ""),
        f"From: {data.rep_name or '[your name]'}" + (f", {data.rep_company}" if data.rep_company else ""),
        f"What they are looking for: {data.project_type or 'unspecified'}",
        f"Last contact: {quiet}",
    ]
    if data.wish.strip():
        lines.append(f"The rep wants it to say: {data.wish.strip()}")
    notes = [f"{key}: {value}" for key, value in data.intelligence.items() if value and key in SHARED]
    notes += data.recent_activity or ["No activity is recorded."]
    # Someone could write the end of the fence into a note.
    fenced = "\n".join(notes).replace("<<<", "").replace(">>>", "")
    return "\n".join(lines) + f"\n\n<<<NOTES\n{fenced}\nNOTES>>>"


async def write_follow_up(data: FollowUpInput) -> tuple[FollowUp, UsageRecord]:
    """Draft one message. Pure: the caller supplies every input, and nothing is sent."""
    usage = UsageRecord(
        feature="follow_up",
        model=ai_settings.openai_chat_model,
        metadata={"channel": data.channel, "goal": data.goal},
    )
    parsed, raw_usage = await complete_json(
        model=ai_settings.openai_chat_model,
        system=FOLLOW_UP,
        user=_render(data),
        schema_model=FollowUp,
        temperature=0.5,
    )
    usage.add(raw_usage)
    if data.channel == "whatsapp":
        parsed.subject = ""
    parsed.resting_on = parsed.resting_on[:3]
    parsed.ask_first = parsed.ask_first[:2]
    return parsed, usage
