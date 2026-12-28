"""Reading a message that somebody sent, for the person who got it.

If it belongs to a lead, that lead is looked up through ``db``, the caller's own RLS-scoped client,
so one they cannot open is a 404 before a single token is spent. The message itself is not stored:
what the rep wants to keep, they save themselves.
"""

from __future__ import annotations

from datetime import date

from dracara_ai.graphs import read_message as graph
from dracara_ai.graphs.read_message import ReadMessage, ReadMessageInput
from dracara_ai.usage import UsageRecord

from app.core.errors import NotFoundError
from app.db.supabase import SupabaseClient


async def read(db: SupabaseClient, *, text: str, lead_id: str | None) -> tuple[ReadMessage, UsageRecord]:
    company_name = None
    if lead_id:
        lead = (
            await db.select(
                "leads",
                params={"select": "id,company_id", "id": f"eq.{lead_id}", "deleted_at": "is.null"},
            )
        ).first()
        if lead is None:
            raise NotFoundError("Lead not found")
        company = (
            await db.select("companies", params={"select": "name", "id": f"eq.{lead['company_id']}"})
        ).first()
        company_name = (company or {}).get("name")
    return await graph.read_message(
        ReadMessageInput(text=text, today=date.today().strftime("%A, %d %B %Y"), company_name=company_name)
    )
