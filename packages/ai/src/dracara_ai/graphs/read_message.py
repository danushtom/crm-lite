"""Reading what somebody wrote: who they are, what they want, and what to do about it.

A single structured completion. The message comes from outside, so it is fenced like web content,
and nothing it says is acted on: the result goes back to the rep, who keeps what is right.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from ..client import complete_json
from ..config import ai_settings
from ..prompts import READ_MESSAGE
from ..usage import UsageRecord

Intent = Literal["buying", "question", "objection", "postpone", "decline", "complaint", "other"]
Mood = Literal["good", "neutral", "doubtful", "upset"]
ProjectType = Literal["mvp", "saas", "ai", "webapp", "erp", "other"]

#: More than a long email thread. The rest rarely says anything new.
MOST_CHARACTERS = 20_000


class Sender(BaseModel):
    name: str = ""
    role: str = ""
    email: str = ""
    phone: str = ""
    company: str = ""
    website: str = ""


class Learned(BaseModel):
    """What belongs into the notes on the lead, in the words of the message. Empty if it says nothing."""

    pain_points: str = ""
    budget_hints: str = ""
    decision_makers: str = ""
    tech_stack: str = ""
    competitors_involved: str = ""
    objections_raised: str = ""


class ReadMessage(BaseModel):
    summary: str
    intent: Intent = "other"
    mood: Mood = "neutral"
    #: What they ask, and what they want to have.
    asks: list[str] = Field(default_factory=list)
    next_step: str = ""
    #: In how many days the next step is due.
    next_in_days: int = 1
    learned: Learned = Field(default_factory=Learned)
    sender: Sender = Field(default_factory=Sender)
    project_type: ProjectType | Literal[""] = ""


class ReadMessageInput(BaseModel):
    text: str
    #: The day it is, for "by Friday".
    today: str
    company_name: str | None = None


def _render(data: ReadMessageInput) -> str:
    # Whoever writes the message could write the end of the fence into it.
    fenced = data.text[:MOST_CHARACTERS].replace("<<<", "").replace(">>>", "")
    known = f"The lead it belongs to: {data.company_name}" if data.company_name else "It may be from somebody new."
    return f"Today is {data.today}.\n{known}\n\n<<<MESSAGE\n{fenced}\nMESSAGE>>>"


async def read_message(data: ReadMessageInput) -> tuple[ReadMessage, UsageRecord]:
    """Read one message. Pure: the caller supplies every input, and nothing is stored."""
    usage = UsageRecord(feature="read_message", model=ai_settings.openai_chat_model, metadata={})
    parsed, raw_usage = await complete_json(
        model=ai_settings.openai_chat_model,
        system=READ_MESSAGE,
        user=_render(data),
        schema_model=ReadMessage,
        temperature=0.1,
    )
    usage.add(raw_usage)
    parsed.asks = parsed.asks[:6]
    parsed.next_in_days = min(max(parsed.next_in_days, 0), 90)
    return parsed, usage
