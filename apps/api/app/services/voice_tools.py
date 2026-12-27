"""Tools the voice agent can invoke mid-call, dispatched by `tool_name` from the platform's
tool-call webhook (see app/api/v1/endpoints/voice_webhooks.py).

Every function is scoped by `org_id`, which the webhook handler has already resolved from a
trusted, signature-verified, DB-backed lookup -- never from an argument the LLM/platform
payload supplies directly (that argument is hallucination/prompt-injection-controllable in a
way the webhook's own resolved call_id is not). Keep each tool to 1-2 DB round trips: this
runs on the critical path of a live phone call.

`dispatch()` additionally enforces the agent's own data-access policy -- which tools it may
call, and which lead fields it may be told. That check belongs *here* rather than only in the
tool definitions sent to the platform: the declarations are advisory (a tool call can arrive
for a tool that was never declared, whether through a vendor-side edit, a stale assistant
configuration or a model that has been talked into inventing one), while this function is the
only path from a tool call to the database. The policy is read from the `voice_agents` row that
the resolved `calls` row points at -- not from the payload, for the same reason `org_id` is not.
"""

from __future__ import annotations

import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable

from dracara_ai import voice_script
from dracara_ai.errors import AiError
from dracara_billing import parse_instant

from app.core.errors import ConflictError, NotFoundError
from app.db.supabase import SupabaseAdminClient
from app.services import call_rules, negotiation, phone
from app.services import leads as lead_service
from app.services.ai import knowledge_base

logger = logging.getLogger(__name__)

ToolFn = Callable[[str, dict[str, Any], SupabaseAdminClient], Awaitable[dict[str, Any]]]


async def check_consent(org_id: str, arguments: dict[str, Any], admin_db: SupabaseAdminClient) -> dict[str, Any]:
    contact_id = arguments.get("contact_id")
    if not contact_id:
        return {"error": "contact_id is required"}
    result = await admin_db.select(
        "contacts",
        params={"select": "ai_call_consent", "id": f"eq.{contact_id}", "organization_id": f"eq.{org_id}"},
    )
    row = result.first()
    return {"consented": bool(row and row.get("ai_call_consent"))}


#: Where each shareable field actually lives. A field the organization did not tick is never
#: read into the response, so an agent cannot be told a budget or an internal note by accident.
#: Keys are `dracara_ai.voice_script.LEAD_FIELDS`; the UI offers exactly this vocabulary.
_LEAD_FIELD_SOURCES: dict[str, tuple[str, str]] = {
    "company_name": ("company", "name"),
    "project_type": ("lead", "project_type"),
    "stage": ("opportunity", "stage"),
    "quoted_value": ("opportunity", "quoted_value"),
    "tags": ("lead", "tags"),
    "next_followup_date": ("lead", "next_followup_date"),
    "last_contact_date": ("lead", "last_contact_date"),
    "budget_range": ("intelligence", "budget_range"),
    "timeline": ("intelligence", "timeline"),
    "pain_points": ("intelligence", "pain_points"),
    "decision_makers": ("intelligence", "decision_makers"),
    "tech_stack": ("opportunity", "tech_stack"),
    "notes": ("intelligence", "notes"),
}


async def get_lead_context(
    org_id: str,
    arguments: dict[str, Any],
    admin_db: SupabaseAdminClient,
    *,
    allowed_fields: list[str] | None = None,
) -> dict[str, Any]:
    """What the CRM knows about this lead -- limited to the fields the organization shared.

    `allowed_fields` comes from the agent's policy, resolved in `dispatch`. None means "whatever
    the policy default is", never "everything": an agent with no policy row still gets the
    conservative default set rather than the whole intelligence panel.
    """
    lead_id = arguments.get("lead_id")
    if not lead_id:
        return {"error": "lead_id is required"}
    try:
        lead = await lead_service.get_lead(admin_db, lead_id)
    except NotFoundError:
        return {"error": "lead not found"}
    if lead.get("organization_id") != org_id:
        return {"error": "lead not found"}

    fields = allowed_fields if allowed_fields is not None else list(voice_script.DEFAULT_LEAD_FIELDS)
    wanted = {f for f in fields if f in _LEAD_FIELD_SOURCES}
    if not wanted:
        return {"shared": {}, "note": "This agent has not been given access to CRM lead data."}
    sources = {_LEAD_FIELD_SOURCES[f][0] for f in wanted}

    # Only the rows a chosen field actually needs: three lookups is already a lot to do while
    # someone waits on the phone.
    company: dict[str, Any] = {}
    if "company" in sources and lead.get("company_id"):
        found = await admin_db.select(
            "companies",
            params={"select": "name", "id": f"eq.{lead['company_id']}", "organization_id": f"eq.{org_id}"},
        )
        company = found.first() or {}

    opportunity: dict[str, Any] = {}
    if "opportunity" in sources:
        found = await admin_db.select(
            "opportunities",
            params={
                "select": "stage,quoted_value,tech_stack",
                "lead_id": f"eq.{lead_id}",
                "status": "eq.active",
                "deleted_at": "is.null",
                "limit": "1",
            },
        )
        opportunity = found.first() or {}

    intelligence: dict[str, Any] = {}
    if "intelligence" in sources:
        intelligence = await lead_service.get_lead_intelligence(admin_db, lead_id) or {}

    rows = {"lead": lead, "company": company, "opportunity": opportunity, "intelligence": intelligence}
    shared: dict[str, Any] = {}
    for field in voice_script.LEAD_FIELDS:
        if field not in wanted:
            continue
        source, key = _LEAD_FIELD_SOURCES[field]
        value = rows[source].get(key)
        if value not in (None, "", [], {}):
            shared[field] = value
    return {"shared": shared}


#: How a model may word that someone wants to be left alone. Assistants that were set up before
#: `do_not_call` existed only send this text. Reading too much into it costs a call; reading too
#: little into it means calling someone who was promised that nobody would.
_NO_MORE_CALLS = re.compile(
    r"not[ _-]?interested|do[ _-]?n[o']?t[ _-]?(call|contact)|stop[ _-]?call|no[ _-]?more[ _-]?call"
    r"|opt(ed)?[ _-]?out|unsubscribe|remove[d]?\b|\bdnc\b",
    re.IGNORECASE,
)


async def _stop_calling(org_id: str, call_id: str, admin_db: SupabaseAdminClient) -> None:
    """Take back the consent of whoever is on the phone, so that the agent's promise not to call
    again holds: outbound calls are refused without it. The same person can be on file more than
    once, and with their number written differently, so every contact who would be reached by
    that number is included."""
    scope = {"organization_id": f"eq.{org_id}"}
    result = await admin_db.select(
        "calls",
        params={"select": "contact_id,direction,from_number,to_number", "id": f"eq.{call_id}", **scope},
    )
    call = result.first()
    if call is None:
        return
    withdrawn = {
        "ai_call_consent": False,
        "ai_call_consent_at": None,
        "ai_call_consent_recorded_by": None,
        "ai_call_consent_source": None,
        "ai_call_consent_note": None,
        # Makes a later consent say how it came about, see the legal_safety migration.
        "ai_call_opted_out_at": datetime.now(timezone.utc).isoformat(),
    }
    reached = {str(call["contact_id"])} if call.get("contact_id") else set()
    number = call.get("from_number" if call.get("direction") == "inbound" else "to_number")
    if number:
        listed = await admin_db.select(
            "contacts",
            params={"select": "id,phone", "phone": "not.is.null", "limit": "10000", **scope},
        )
        reached |= {
            str(c["id"]) for c in listed.rows if call_rules.same_number(c.get("phone"), number)
        }
    if reached:
        await admin_db.update(
            "contacts", {"id": f"in.({','.join(sorted(reached))})", **scope}, withdrawn
        )
    logger.info("voice_call_consent_withdrawn org_id=%s call_id=%s", org_id, call_id)


async def log_call_outcome(org_id: str, arguments: dict[str, Any], admin_db: SupabaseAdminClient) -> dict[str, Any]:
    call_id = arguments.get("call_id")
    outcome = arguments.get("outcome")
    if not call_id or not outcome:
        return {"error": "call_id and outcome are required"}
    # First, so that it holds even if recording the rest fails.
    if arguments.get("do_not_call") is True or _NO_MORE_CALLS.search(str(outcome)):
        await _stop_calling(org_id, call_id, admin_db)
    await admin_db.update(
        "calls",
        {"id": f"eq.{call_id}", "organization_id": f"eq.{org_id}"},
        {"outcome": outcome, "summary": arguments.get("summary")},
    )
    return {"logged": True}


async def update_deal_stage(org_id: str, arguments: dict[str, Any], admin_db: SupabaseAdminClient) -> dict[str, Any]:
    lead_id = arguments.get("lead_id")
    stage = arguments.get("stage")
    if not lead_id or not stage:
        return {"error": "There is no deal on this call, or no stage was given"}
    existing = await admin_db.select(
        "opportunities",
        params={
            "select": "id",
            "lead_id": f"eq.{lead_id}",
            "status": "eq.active",
            "deleted_at": "is.null",
            "organization_id": f"eq.{org_id}",
            "limit": "1",
        },
    )
    opportunity = existing.first()
    if opportunity is None:
        return {"error": "opportunity not found"}
    updated = await lead_service.set_stage(admin_db, opportunity["id"], stage)
    return {"stage": updated.get("stage")}


async def book_appointment(org_id: str, arguments: dict[str, Any], admin_db: SupabaseAdminClient) -> dict[str, Any]:
    """Unlike the other tools, `lead_id`/`owner_id` here would otherwise flow straight from
    the LLM's tool-call arguments into an INSERT -- the one place in this module where a
    hallucinated or manipulated argument could create a row attributed to another org entirely
    (meetings.organization_id is derived from whichever of lead_id/owner_id is present). Both
    are resolved against org_id before they're trusted, exactly like every other tool here."""
    lead_id = arguments.get("lead_id")
    title = arguments.get("title") or "Meeting booked by AI agent"
    scheduled_at = arguments.get("scheduled_at")
    if not scheduled_at:
        return {"error": "scheduled_at is required"}

    owner_id: str | None = None
    if lead_id:
        lead_result = await admin_db.select(
            "leads", params={"select": "owner_id,organization_id", "id": f"eq.{lead_id}"}
        )
        lead = lead_result.first()
        if lead is None or lead.get("organization_id") != org_id:
            return {"error": "lead not found"}
        owner_id = lead.get("owner_id")
    else:
        requested_owner = arguments.get("owner_id")
        if not requested_owner:
            return {"error": "We don't know who this is yet. Ask for their name and use save_caller first."}
        owner_result = await admin_db.select(
            "users",
            params={"select": "id", "id": f"eq.{requested_owner}", "organization_id": f"eq.{org_id}"},
        )
        if owner_result.first() is None:
            return {"error": "owner not found in this organization"}
        owner_id = requested_owner

    result = await admin_db.insert(
        "meetings",
        {
            "lead_id": lead_id,
            "owner_id": owner_id,
            "title": title,
            "scheduled_at": scheduled_at,
            "duration_minutes": arguments.get("duration_minutes", 30),
        },
    )
    meeting = result.one("Meeting")
    return {
        "meeting_id": meeting["id"],
        # The worker's `calendar_push` job (every two minutes) forwards CRM-created meetings to
        # the owner's Google Calendar, so this is now true rather than the apology it replaced.
        # It is still asynchronous and it still depends on that rep having connected Google, so
        # the wording promises "shortly", not "already done".
        "note": "Booked. It will appear on the rep's calendar shortly.",
    }


async def search_knowledge_base(org_id: str, arguments: dict[str, Any], admin_db: SupabaseAdminClient) -> dict[str, Any]:
    """Look something up in the agent's uploaded documents (pricing sheets, FAQs, scripts).

    Note which two arguments are *not* taken from `arguments`: `org_id` is the webhook's resolved
    value, and `voice_agent_id` is read from the `calls` row this tool call belongs to. Qdrant has
    no row-level security, so its payload filter is the entire tenant boundary -- accepting either
    from the model's tool-call arguments would let a hallucinated (or injected) id read another
    organization's pricing. The query text is the only thing the model gets to choose.
    """
    query = arguments.get("query")
    if not query:
        return {"error": "query is required"}

    call_id = arguments.get("call_id")
    if not call_id:
        return {"error": "call_id is required"}
    call_result = await admin_db.select(
        "calls",
        params={"select": "voice_agent_id", "id": f"eq.{call_id}", "organization_id": f"eq.{org_id}"},
    )
    call = call_result.first()
    if call is None:
        return {"error": "call not found"}

    try:
        passages = await knowledge_base.search(
            organization_id=org_id,
            voice_agent_id=call["voice_agent_id"],
            query=str(query)[:500],
            limit=int(arguments.get("limit") or 3),
        )
    except AiError as exc:
        # Mid-call, on a live phone line: degrade to "I don't have that to hand" rather than
        # failing the tool call and leaving the agent silent.
        logger.warning("voice_kb_search_failed org_id=%s error=%s", org_id, exc)
        return {"passages": [], "note": "The knowledge base is unavailable right now."}

    if not passages:
        return {
            "passages": [],
            "note": "Nothing in the uploaded documents covers this. Do not guess an answer.",
        }
    return {"passages": passages}


async def _call_and_agent(
    org_id: str, arguments: dict[str, Any], admin_db: SupabaseAdminClient
) -> tuple[dict[str, Any] | None, dict[str, Any]]:
    """The call this is about, and its agent, both from our own rows."""
    found = await admin_db.select(
        "calls",
        params={"select": "*", "id": f"eq.{arguments.get('call_id')}", "organization_id": f"eq.{org_id}"},
    )
    call = found.first()
    if call is None:
        return None, {}
    agent = await admin_db.select(
        "voice_agents",
        params={
            "select": "id,name,negotiation",
            "id": f"eq.{call['voice_agent_id']}",
            "organization_id": f"eq.{org_id}",
        },
    )
    return call, agent.first() or {}


async def _task(
    admin_db: SupabaseAdminClient, call: dict[str, Any], *, title: str, notes: str | None, due_at: datetime,
    dedupe: str,
) -> bool:
    """Something for the person who owns the deal, on their list and in their notifications."""
    lead_id = call.get("lead_id")
    if not lead_id:
        return False
    lead = await admin_db.select(
        "leads",
        params={
            "select": "owner_id",
            "id": f"eq.{lead_id}",
            "organization_id": f"eq.{call['organization_id']}",
        },
    )
    owner_id = (lead.first() or {}).get("owner_id")
    if not owner_id:
        return False
    await admin_db.insert(
        "tasks",
        {
            "lead_id": lead_id,
            "owner_id": owner_id,
            "title": title[:200],
            "notes": notes,
            "due_at": due_at.isoformat(),
        },
    )
    try:
        await admin_db.insert(
            "notifications",
            {
                "user_id": owner_id,
                "type": "agent_task",
                "title": title[:200],
                "body": notes,
                "metadata": {"lead_id": lead_id, "call_id": call["id"]},
                "dedupe_key": f"agent_task:{call['id']}:{dedupe}",
            },
        )
    except ConflictError:
        pass  # Said already on this call.
    return True


def _amount(value: Any, currency: str) -> str:
    return f"{currency} {value:,.2f}".removesuffix(".00")


async def _rounds(
    org_id: str, call: dict[str, Any], rules: dict[str, Any], name: Any, admin_db: SupabaseAdminClient
) -> tuple[negotiation.Item | None, list[dict[str, Any]]]:
    quoted = currency = None
    if rules.get("quote_discount_percent") and call.get("lead_id"):
        found = await admin_db.select(
            "opportunities",
            params={
                "select": "quoted_value,currency",
                "lead_id": f"eq.{call['lead_id']}",
                "organization_id": f"eq.{org_id}",
                "status": "eq.active",
                "deleted_at": "is.null",
                "limit": "1",
            },
        )
        row = found.first() or {}
        quoted, currency = negotiation.money(row.get("quoted_value")), row.get("currency")
    item = negotiation.find_item(rules, str(name or ""), quoted=quoted, quoted_currency=currency)
    if item is None:
        return None, []
    earlier = await admin_db.select(
        "call_offers",
        params={
            "select": "their_offer,our_offer,in_return,result",
            "call_id": f"eq.{call['id']}",
            "item": f"eq.{item.name}",
            "order": "created_at.asc,id.asc",
        },
    )
    return item, earlier.rows


async def check_offer(org_id: str, arguments: dict[str, Any], admin_db: SupabaseAdminClient) -> dict[str, Any]:
    """What the agent may answer to a price. See app/services/negotiation.py for the reasoning.

    The lowest price never appears in what this returns, unless it is the offer itself."""
    call, agent = await _call_and_agent(org_id, arguments, admin_db)
    rules = agent.get("negotiation") or {}
    if call is None or not negotiation.is_on(rules):
        return {"error": "Prices are not negotiable on this call", "note": "Offer a call back by a colleague."}
    item, history = await _rounds(org_id, call, rules, arguments.get("item"), admin_db)
    if item is None:
        return {
            "error": "That is not in the price list",
            "note": "Ask which of these they mean, or offer a call back by a colleague.",
            "items": [i["name"] for i in rules.get("items") or []],
        }
    offer = negotiation.money(arguments.get("their_offer"))
    in_return = str(arguments.get("in_return") or "").strip()[:300] or None
    reply = negotiation.answer(item, offer, history, in_return=in_return)
    await admin_db.insert(
        "call_offers",
        {
            "call_id": call["id"],
            "lead_id": call.get("lead_id"),
            "item": item.name,
            "currency": item.currency,
            "list_price": str(item.list_price),
            "their_offer": str(offer) if offer is not None else None,
            "our_offer": str(reply.price),
            "in_return": in_return,
            "result": "referred" if reply.kind == "refer" else "countered",
        },
    )
    price = _amount(reply.price, item.currency)
    if reply.kind == "refer":
        said = f"They offered {_amount(offer, item.currency)}." if offer is not None else ""
        await _task(
            admin_db, call,
            title=f"Decide on a price for {item.name}",
            notes=f"{said} The agent went down to {price} and may go no further. They expect a call.".strip(),
            due_at=datetime.now(timezone.utc) + timedelta(days=1),
            dedupe=f"price:{item.name}",
        )
        return {
            "answer": "a colleague decides",
            "say": f"Our price stays at {price}. You can't go further yourself, but you will pass their "
            "offer on, and a colleague gets back to them within a day.",
        }
    if offer is not None and offer >= reply.price:
        return {
            "answer": "yes",
            "price": price,
            "say": f"{price} works. Read back what it is for, the price and the terms, and once they "
            "confirm, use agree_price.",
        }
    if reply.kind == "hold":
        return {
            "answer": "stay",
            "price": price,
            "say": f"Stay friendly and stay at {price}. "
            + (
                "Ask what figure they have in mind, and what matters most to them."
                if offer is None
                else "Explain what they get for it, and ask what they could do in return, or what "
                "could be left out to fit their budget."
            ),
        }
    return {
        "answer": "offer this",
        "price": price,
        "say": f"Offer {price}, for something in return. "
        + ("This is the best you can do, and you may say so." if reply.final else "Then let them answer."),
    }


async def agree_price(org_id: str, arguments: dict[str, Any], admin_db: SupabaseAdminClient) -> dict[str, Any]:
    call, agent = await _call_and_agent(org_id, arguments, admin_db)
    rules = agent.get("negotiation") or {}
    price = negotiation.money(arguments.get("price"))
    if call is None or price is None or not negotiation.is_on(rules):
        return {"error": "item and price are required"}
    item, history = await _rounds(org_id, call, rules, arguments.get("item"), admin_db)
    if item is None:
        return {"error": "That is not in the price list"}
    offered = [p for p in (negotiation.money(h.get("our_offer")) for h in history) if p is not None]
    # Only what check_offer has said on this call counts, whatever the caller says was promised.
    if price < (offered[-1] if offered else item.list_price):
        return {"error": "That price was not offered. Use check_offer with their figure first."}
    terms = str(arguments.get("terms") or "").strip()[:500] or None
    if any(h.get("result") == "agreed" for h in history):
        return {"agreed": True, "note": "This was recorded already."}
    await admin_db.insert(
        "call_offers",
        {
            "call_id": call["id"],
            "lead_id": call.get("lead_id"),
            "item": item.name,
            "currency": item.currency,
            "list_price": str(item.list_price),
            "their_offer": str(price),
            "our_offer": str(price),
            "in_return": terms,
            "result": "agreed",
        },
    )
    passed_on = await _task(
        admin_db, call,
        title=f"Send in writing: {item.name} for {_amount(price, item.currency)}",
        notes=f"Agreed on the phone with an AI agent. {('Terms: ' + terms) if terms else ''}".strip(),
        due_at=datetime.now(timezone.utc) + timedelta(days=1),
        dedupe=f"agreed:{item.name}",
    )
    return {
        "agreed": True,
        "note": "Tell them a colleague sends it in writing, and that it counts once both have confirmed it."
        if passed_on
        else "Ask for their name and email and use save_caller, so that a colleague can send it in writing.",
    }


async def save_caller(org_id: str, arguments: dict[str, Any], admin_db: SupabaseAdminClient) -> dict[str, Any]:
    call, _ = await _call_and_agent(org_id, arguments, admin_db)
    name = str(arguments.get("full_name") or "").strip()
    if call is None or not name:
        return {"error": "full_name is required"}
    email = str(arguments.get("email") or "").strip()
    if call.get("lead_id"):
        # Somebody saved by their number alone, a moment ago, still has no name.
        nameless = {
            "id": f"eq.{call.get('contact_id')}",
            "organization_id": f"eq.{org_id}",
            "full_name": f"eq.Caller {call.get('from_number') or ''}".strip(),
        }
        if call.get("contact_id"):
            await admin_db.update("contacts", nameless, {"full_name": name[:200]})
        return {"saved": True}
    await phone.save_caller(
        admin_db, call,
        full_name=name,
        company_name=str(arguments.get("company_name") or ""),
        email=email if re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email) else None,
        need=str(arguments.get("need") or "").strip() or None,
    )
    return {"saved": True}


async def request_callback(org_id: str, arguments: dict[str, Any], admin_db: SupabaseAdminClient) -> dict[str, Any]:
    call, _ = await _call_and_agent(org_id, arguments, admin_db)
    if call is None:
        return {"error": "call not found"}
    if not call.get("lead_id"):
        # Nobody to call back without a record. The number is enough for one.
        call = {**call, **await phone.save_caller(admin_db, call, full_name=None, company_name=None)}
    now = datetime.now(timezone.utc)
    wanted = parse_instant(arguments.get("when"))
    due = wanted if wanted and now < wanted < now + timedelta(days=90) else now + timedelta(hours=2)
    number = call.get("from_number") if call.get("direction") == "inbound" else call.get("to_number")
    reason = str(arguments.get("reason") or "They asked for a person").strip()
    done = await _task(
        admin_db, call, title=f"Call back {number}", notes=reason[:1000], due_at=due, dedupe="callback"
    )
    return {"noted": True} if done else {"error": "Could not be written down. Give them our email address."}


TOOLS: dict[str, ToolFn] = {
    "check_consent": check_consent,
    "get_lead_context": get_lead_context,
    "log_call_outcome": log_call_outcome,
    "update_deal_stage": update_deal_stage,
    "book_appointment": book_appointment,
    "search_knowledge_base": search_knowledge_base,
    "check_offer": check_offer,
    "agree_price": agree_price,
    "save_caller": save_caller,
    "request_callback": request_callback,
}


async def _policy(
    org_id: str, voice_agent_id: str | None, admin_db: SupabaseAdminClient
) -> dict[str, Any] | None:
    """The agent's data-access policy and prices, read from its own row and scoped by the resolved org."""
    if not voice_agent_id:
        return None
    result = await admin_db.select(
        "voice_agents",
        params={"select": "data_access,negotiation", "id": f"eq.{voice_agent_id}", "organization_id": f"eq.{org_id}"},
    )
    return result.first() or {}


async def dispatch(
    tool_name: str,
    org_id: str,
    arguments: dict[str, Any],
    admin_db: SupabaseAdminClient,
    *,
    voice_agent_id: str | None = None,
    inbound: bool = False,
) -> dict[str, Any]:
    """Run one mid-call tool, if this agent is allowed to.

    `voice_agent_id` comes from the resolved `calls` row in the webhook, never from the payload.
    Omitting it (an older caller, or a call row without an agent) falls back to the conservative
    default policy rather than to "everything allowed" -- a missing policy must not be a
    privilege escalation.
    """
    tool = TOOLS.get(tool_name)
    if tool is None:
        logger.warning("voice_tool_unknown tool=%s", tool_name)
        return {"error": f"Unknown tool: {tool_name}"}

    policy = await _policy(org_id, voice_agent_id, admin_db) or {}
    data_access = policy.get("data_access")
    allowed = voice_script.enabled_tools(data_access) + voice_script.call_tools(
        negotiation=policy.get("negotiation"), inbound=inbound
    )
    if tool_name not in allowed:
        # Refused, and said plainly, so the model tells the caller it cannot do that rather
        # than hallucinating that it did. A write tool (booking, stage change) that reached
        # here while switched off is the case this exists for.
        logger.warning(
            "voice_tool_refused tool=%s org_id=%s agent=%s", tool_name, org_id, voice_agent_id
        )
        return {
            "error": f"{tool_name} is not enabled for this agent",
            "note": "Tell the caller you cannot do that on this call and offer a callback.",
        }

    logger.info("voice_tool_call tool=%s org_id=%s", tool_name, org_id)
    if tool_name == "get_lead_context":
        return await get_lead_context(
            org_id,
            arguments,
            admin_db,
            allowed_fields=voice_script.shared_lead_fields(data_access),
        )
    return await tool(org_id, arguments, admin_db)
