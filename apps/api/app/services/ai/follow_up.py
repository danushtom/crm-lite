"""Follow-ups: gathering what the CRM knows about a lead, as the person who asks.

Every read goes through ``db``, the caller's own RLS-scoped client, so a lead they cannot open is a
404 before a single token is spent. Nothing is stored and nothing is sent: the draft goes back to
the browser, and what becomes of it is up to the rep.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from dracara_ai.graphs import follow_up as graph
from dracara_ai.graphs.follow_up import SHARED, FollowUp, FollowUpInput
from dracara_ai.usage import UsageRecord

from app.core.errors import NotFoundError
from app.db.supabase import SupabaseClient

#: Talking or writing to somebody. A note or a change of stage is not contact.
CONTACT = {"call", "email", "meeting", "proposal_sent"}


def days_since(value: str | None, now: datetime | None = None) -> int | None:
    if not value:
        return None
    try:
        then = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if then.tzinfo is None:
        then = then.replace(tzinfo=timezone.utc)
    return max(0, ((now or datetime.now(timezone.utc)) - then).days)


async def write_for_lead(
    db: SupabaseClient,
    *,
    lead_id: str,
    rep: dict[str, Any],
    channel: str,
    goal: str,
    wish: str,
) -> tuple[FollowUp, UsageRecord]:
    lead = (
        await db.select(
            "leads",
            params={
                "select": "id,project_type,company_id,primary_contact_id,last_contact_date",
                "id": f"eq.{lead_id}",
                "deleted_at": "is.null",
            },
        )
    ).first()
    if lead is None:
        raise NotFoundError("Lead not found")
    company = (
        await db.select("companies", params={"select": "name", "id": f"eq.{lead['company_id']}"})
    ).first() or {}
    contact: dict[str, Any] = {}
    if lead.get("primary_contact_id"):
        contact = (
            await db.select(
                "contacts",
                params={"select": "full_name,role", "id": f"eq.{lead['primary_contact_id']}"},
            )
        ).first() or {}
    intelligence = (
        await db.select("lead_intelligence", params={"select": ",".join(SHARED), "lead_id": f"eq.{lead_id}"})
    ).first() or {}
    activities = (
        await db.select(
            "activities",
            params={
                "select": "type,description,outcome,created_at",
                "lead_id": f"eq.{lead_id}",
                # Notes are for colleagues, and how a deal moves through its stages is none of the
                # customer's business.
                "type": f"in.({','.join(sorted(CONTACT))})",
                "order": "created_at.desc,id.desc",
                "limit": "8",
            },
        )
    ).rows
    last = next((a.get("created_at") for a in activities if a.get("type") in CONTACT), None)

    data = FollowUpInput(
        channel=channel,
        goal=goal,
        wish=wish,
        company_name=company.get("name") or "their company",
        contact_name=contact.get("full_name"),
        contact_role=contact.get("role"),
        project_type=lead.get("project_type"),
        rep_name=rep.get("full_name"),
        rep_company=(rep.get("organizations") or {}).get("name"),
        days_quiet=days_since(last or lead.get("last_contact_date")),
        intelligence=intelligence,
        recent_activity=[
            f"{(a.get('created_at') or '')[:10]} {a.get('type')}: {(a.get('description') or '')[:400]}"
            + (f" (outcome: {a['outcome'][:120]})" if a.get("outcome") else "")
            for a in activities
        ],
    )
    return await graph.write_follow_up(data)
