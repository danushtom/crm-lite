"""What AI apps from outside can do in the CRM, as a list.

A tool is an address of this API with words around it that say what it is for. It is called as the
person who connected the app, so every check that holds for the screens holds here too: row-level
security, roles, the plan. Nothing in this module reads the database by itself.

Left out on purpose: deleting, inviting people, changing access, billing, and anything that places a
call. A call costs money and rings a real phone, so a person presses that button.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import quote

STAGES = [
    "prospect", "contacting", "discovery_scheduled", "requirements_gathering", "solution_design",
    "proposal_sent", "negotiation", "won", "delivery_transition", "on_hold", "followup_later", "lost",
]
PROJECTS = ["mvp", "saas", "ai", "webapp", "erp", "other"]
SOURCES = ["cold_call", "referral", "website", "linkedin", "other"]

#: Of a long list, this many entries are passed on, and of a long text this many characters.
MOST = 100
LONGEST = 6_000

#: Fields that nobody needs to answer a question.
LEAVE_OUT = frozenset(
    {
        "organization_id", "avatar_url", "logo_url", "row_version", "embedding", "metadata",
        "deleted_at", "google_event_id", "request_id", "recording_url", "provider_call_id",
    }
)


@dataclass(frozen=True)
class Tool:
    name: str
    title: str
    method: str
    path: str
    about: str
    takes: dict[str, dict[str, Any]] = field(default_factory=dict)
    needs: tuple[str, ...] = ()

    @property
    def reads(self) -> bool:
        return self.method == "GET"

    def show(self) -> dict[str, Any]:
        """The form in which the Model Context Protocol lists it."""
        return {
            "name": self.name,
            "title": self.title,
            "description": self.about,
            "inputSchema": {
                "type": "object",
                "properties": self.takes,
                "required": list(self.needs),
                "additionalProperties": False,
            },
            "annotations": {
                "readOnlyHint": self.reads,
                "destructiveHint": False,
                "idempotentHint": self.method in ("GET", "PATCH"),
                "openWorldHint": False,
            },
        }

    def request(self, args: dict[str, Any]) -> tuple[str, dict[str, Any]]:
        """Address and remaining values. Raises ``ValueError`` in words that help to do better."""
        args = {name: value for name, value in args.items() if value is not None}
        unknown = sorted(set(args) - set(self.takes))
        if unknown:
            known = ", ".join(self.takes) or "nothing"
            raise ValueError(f"There is no {unknown[0]} here. It takes: {known}.")
        for name in self.needs:
            if args.get(name) in (None, ""):
                raise ValueError(f"{name} is missing.")
        path = self.path
        for name in re.findall(r"{(\w+)}", self.path):
            # Quoted, so that an id can never lead to another address.
            path = path.replace("{" + name + "}", quote(str(args.pop(name)), safe=""))
        return path, args


def text(about: str) -> dict[str, Any]:
    return {"type": "string", "description": about}


def day(about: str) -> dict[str, Any]:
    return {"type": "string", "format": "date", "description": about}


def moment(about: str) -> dict[str, Any]:
    return {"type": "string", "format": "date-time", "description": about}


def whole(about: str) -> dict[str, Any]:
    return {"type": "integer", "description": about}


def number(about: str) -> dict[str, Any]:
    return {"type": "number", "description": about}


def yes(about: str) -> dict[str, Any]:
    return {"type": "boolean", "description": about}


def one_of(choices: list[str], about: str) -> dict[str, Any]:
    return {"type": "string", "enum": choices, "description": about}


_PAGE = {
    "limit": whole("How many, 100 at most."),
    "offset": whole("How many to pass over, for more of a list."),
}

_LEAD = text("Id of the lead.")
_DEAL = text("Id of the opportunity.")

TOOLS: list[Tool] = [
    Tool("who_am_i", "See who you act as", "GET", "/auth/me", "The person who connected you, their role, and what it allows."),
    Tool("overview", "Look at the pipeline", "GET", "/dashboard", "Key figures: open deals by stage, their value, what was won, and what needs attention."),
    Tool("follow_ups", "Look at the follow-ups", "GET", "/dashboard/follow-ups", "Leads and tasks that are overdue, due today or coming up."),
    Tool("trend", "Look at the months", "GET", "/dashboard/trend", "What was won and what came in, month by month.", {"months": whole("How many months back.")}),
    Tool(
        "find_leads", "Find leads", "GET", "/leads", "Leads with their company and open deals, newest first.",
        {
            "search": text("Part of the company's name."), "stage": one_of(STAGES, "Only this stage."), "owner_id": text("Id of whoever looks after them."),
            "lead_source": one_of(SOURCES, "Only from this source."), "project_type": one_of(PROJECTS, "Only this kind of project."), **_PAGE,
        },
    ),
    Tool("get_lead", "Read a lead", "GET", "/leads/{lead_id}", "Everything about one lead: company, contact, deals, and what is known about their needs.", {"lead_id": _LEAD, "include_related": yes("Whether to add deals, tasks and notes. Mostly true.")}, ("lead_id",)),
    Tool("lead_history", "Read what happened with a lead", "GET", "/leads/{lead_id}/activities", "Calls, emails, notes and moves of a lead, newest first.", {"lead_id": _LEAD, **_PAGE}, ("lead_id",)),
    Tool("find_opportunities", "Find deals", "GET", "/opportunities", "Deals with their stage, value and score.", {"stage": one_of(STAGES, "Only this stage."), "status": one_of(["active", "won", "lost", "on_hold"], "Only these."), **_PAGE}),
    Tool("get_opportunity", "Read a deal", "GET", "/opportunities/{opportunity_id}", "Everything about one deal.", {"opportunity_id": _DEAL}, ("opportunity_id",)),
    Tool("proposals_of_deal", "Look at the proposals of a deal", "GET", "/opportunities/{opportunity_id}/proposals", "Each version of the proposal with its price and state.", {"opportunity_id": _DEAL, **_PAGE}, ("opportunity_id",)),
    Tool("find_companies", "Find companies", "GET", "/companies", "Companies by name.", {"search": text("Part of the name."), **_PAGE}),
    Tool("find_contacts", "Find contacts", "GET", "/contacts", "People at companies, with how to reach them.", {"search": text("Part of the name or email."), "company_id": text("Id of a company."), **_PAGE}),
    Tool("find_tasks", "Find tasks", "GET", "/tasks", "Follow-up tasks.", {"status": one_of(["pending", "snoozed", "completed", "cancelled"], "Only these."), "lead_id": text("Id of a lead."), "mine": yes("Only the person's own."), **_PAGE}),
    Tool("find_meetings", "Find meetings", "GET", "/meetings", "Meetings with leads and how they went.", {"status": one_of(["scheduled", "completed", "cancelled", "rescheduled"], "Only these."), "scheduled_from": text("From this moment on, such as 2026-12-28T00:00:00Z."), "scheduled_to": text("Until this moment."), **_PAGE}),
    Tool("find_calls", "Find calls of the AI agents", "GET", "/voice-agents/calls", "Phone calls that the AI voice agents made or took, with their result.", {"lead_id": text("Id of a lead."), "contact_id": text("Id of a contact."), "voice_agent_id": text("Id of an agent."), "status": one_of(["queued", "ringing", "in_progress", "completed", "failed", "no_consent_blocked"], "Only these."), "direction": one_of(["inbound", "outbound"], "Only these."), "days": whole("Only the last so many days."), **_PAGE}),
    Tool("get_call", "Read a call", "GET", "/voice-agents/calls/{call_id}", "One call with its summary and what was said.", {"call_id": text("Id of the call.")}, ("call_id",)),
    Tool("team", "Look up the team", "GET", "/agents", "Colleagues with their role, for the ids of owners.", {**_PAGE}),
    Tool("add_company", "Add a company", "POST", "/companies", "Adds a company. Look first whether it is there already.", {"name": text("Name."), "industry": text("Industry."), "website": text("Address of the website."), "location": text("City and country."), "size": text("Such as 11-50."), "segment": one_of(["sme", "startup", "enterprise"], "Which kind.")}, ("name",)),
    Tool("add_contact", "Add a contact", "POST", "/contacts", "Adds a person at a company. Look first whether they are there already.", {"company_id": text("Id of the company."), "full_name": text("Name."), "role": text("What they do there."), "email": text("Email address."), "phone": text("With country code, such as +91…"), "is_primary": yes("Whether they are the main contact.")}, ("company_id", "full_name")),
    Tool("add_lead", "Add a lead", "POST", "/leads", "Makes a lead for a company that is there.", {"company_id": text("Id of the company."), "project_type": one_of(PROJECTS, "What they want to have built."), "lead_source": one_of(SOURCES, "Where they come from."), "primary_contact_id": text("Id of the contact."), "next_followup_date": day("When to follow up."), "tags": {"type": "array", "items": {"type": "string"}, "description": "Tags."}}, ("company_id", "project_type", "lead_source")),
    Tool("change_lead", "Change a lead", "PATCH", "/leads/{lead_id}", "Changes what you name and leaves the rest.", {"lead_id": _LEAD, "owner_id": text("Id of whoever looks after it from now on."), "next_followup_date": day("When to follow up."), "last_contact_date": day("When there was contact."), "project_type": one_of(PROJECTS, "What they want."), "tags": {"type": "array", "items": {"type": "string"}, "description": "All tags; they take the place of the ones there."}}, ("lead_id",)),
    Tool("note_needs", "Note what a lead needs", "PATCH", "/leads/{lead_id}/intelligence", "Notes what is known about their needs. A field you give takes the place of what stood there, so read the lead first.", {"lead_id": _LEAD, "pain_points": text("What troubles them."), "budget_hints": text("What they said about money."), "decision_makers": text("Who decides."), "competitors_involved": text("Who else they talk to."), "objections_raised": text("What they had against it."), "tech_stack": text("What they use."), "strategic_notes": text("Anything else that matters.")}, ("lead_id",)),
    Tool("add_note", "Note something about a lead", "POST", "/leads/{lead_id}/activities", "Adds a call, email, meeting or note to a lead's history. It sends nothing.", {"lead_id": _LEAD, "type": one_of(["call", "email", "meeting", "note"], "What it was."), "description": text("What happened."), "outcome": text("What came of it.")}, ("lead_id", "type", "description")),
    Tool("add_task", "Add a task", "POST", "/leads/{lead_id}/tasks", "Adds a follow-up task to a lead.", {"lead_id": _LEAD, "title": text("What to do."), "due_at": moment("When, with time zone, such as 2026-12-31T10:00:00+05:30."), "notes": text("Anything to remember.")}, ("lead_id", "title", "due_at")),
    Tool("change_task", "Change a task", "PATCH", "/tasks/{task_id}", "Completes, moves or renames a task.", {"task_id": text("Id of the task."), "status": one_of(["pending", "completed", "cancelled"], "Its new state."), "due_at": moment("When it is due."), "outcome_note": text("What came of it."), "title": text("What to do.")}, ("task_id",)),
    Tool("add_opportunity", "Add a deal", "POST", "/leads/{lead_id}/opportunities", "Adds a deal to a lead.", {"lead_id": _LEAD, "title": text("Title."), "stage": one_of(STAGES, "Where it begins."), "quoted_value": number("What it is worth."), "currency": text("Such as INR."), "timeline_weeks": whole("How many weeks it takes.")}, ("lead_id", "title")),
    Tool("change_opportunity", "Change a deal", "PATCH", "/opportunities/{opportunity_id}", "Moves a deal to another stage, or changes its value or title. The history keeps the move.", {"opportunity_id": _DEAL, "stage": one_of(STAGES, "The new stage."), "status": one_of(["active", "won", "lost", "on_hold"], "How it stands."), "quoted_value": number("What it is worth."), "currency": text("Such as INR."), "deal_probability": whole("How likely, in percent."), "title": text("Title."), "timeline_weeks": whole("How many weeks it takes.")}, ("opportunity_id",)),
]

BY_NAME = {tool.name: tool for tool in TOOLS}


def slim(value: Any) -> Any:
    """Leaves out what is empty or of no use, and cuts what is long. Long lists cost, and hide
    what matters."""
    if isinstance(value, dict):
        kept = {name: slim(part) for name, part in value.items() if name not in LEAVE_OUT}
        return {name: part for name, part in kept.items() if part not in (None, "", [], {})}
    if isinstance(value, list):
        kept = [slim(part) for part in value[:MOST]]
        if len(value) > MOST:
            kept.append(f"and {len(value) - MOST} more that are not shown")
        return kept
    if isinstance(value, str) and len(value) > LONGEST:
        return value[:LONGEST] + " [cut here, it goes on]"
    return value
