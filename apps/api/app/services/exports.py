"""Copies of data to take along: a person's own, and a whole workspace.

CSV in a ZIP, because every other program can read that. Everything is read with the *caller's*
client, so row-level security decides what is in a copy -- the same as on screen.
"""

from __future__ import annotations

import csv
import io
import json
import logging
import tempfile
import zipfile
from datetime import datetime, timezone
from typing import Any, Iterator

from app.core.config import settings
from app.db.supabase import SupabaseClient
from app.services import storage

logger = logging.getLogger(__name__)

_PAGE = 1000
#: Copies up to this size stay in memory; larger ones go to a temporary file.
_IN_MEMORY = 20 * 1024 * 1024
#: Files are included until they add up to this. The rest is listed, to be fetched one by one.
_MAX_FILES_BYTES = 500 * 1024 * 1024

#: Of no use elsewhere, or a secret.
_LEFT_OUT = frozenset(
    {"organization_id", "google_access_token", "google_refresh_token", "script_snapshot", "dedupe_key", "phone_key"}
)

#: What a workspace consists of: file name -> (table, columns, order).
WORKSPACE_TABLES: dict[str, tuple[str, str, str]] = {
    "companies": ("companies", "*", "created_at.asc,id.asc"),
    "contacts": ("contacts", "*", "created_at.asc,id.asc"),
    "leads": ("leads", "*", "created_at.asc,id.asc"),
    "lead notes": ("lead_intelligence", "*", "lead_id.asc"),
    "opportunities": ("opportunities", "*", "created_at.asc,id.asc"),
    "proposals": ("proposals", "*", "created_at.asc,id.asc"),
    "tasks": ("tasks", "*", "created_at.asc,id.asc"),
    "meetings": ("meetings", "*", "scheduled_at.asc,id.asc"),
    "activities": ("activities", "*", "performed_at.asc,id.asc"),
    "calls": ("calls", "*", "created_at.asc,id.asc"),
    "prices talked about": ("call_offers", "*", "created_at.asc,id.asc"),
    "calls waiting": ("call_queue", "*", "created_at.asc,id.asc"),
    "call minutes": ("call_usage", "*", "occurred_at.asc,call_id.asc"),
    "ai agents": ("voice_agents", "*", "created_at.asc,id.asc"),
    "ai agent documents": ("voice_agent_documents", "*", "created_at.asc,id.asc"),
    "team": (
        "users",
        "id,full_name,email,timezone,is_active,created_at,deleted_at,roles(name)",
        "created_at.asc,id.asc",
    ),
}


def _cell(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=False)
    text = str(value)
    # A spreadsheet runs text that starts like this as a formula, and anyone who fills in a lead
    # form can write such a text. An apostrophe stops that. Numbers are left as they are.
    if text[:1] in ("=", "+", "-", "@", "\t", "\r"):
        try:
            float(text)
        except ValueError:
            return "'" + text
    return text


def to_csv(rows: list[dict[str, Any]]) -> str:
    columns: dict[str, None] = {}
    for row in rows:
        columns.update(dict.fromkeys(k for k in row if k not in _LEFT_OUT))
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(columns)
    writer.writerows([_cell(row.get(c)) for c in columns] for row in rows)
    # Excel reads the file in the local alphabet without this mark.
    return "\ufeff" + out.getvalue()


async def _all(db: SupabaseClient, table: str, params: dict[str, str]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    while True:
        page = await db.select(
            table, params={**params, "limit": str(_PAGE), "offset": str(len(rows))}
        )
        rows.extend(page.rows)
        if len(page.rows) < _PAGE:
            return rows


class _Archive:
    def __init__(self) -> None:
        self._file = tempfile.SpooledTemporaryFile(max_size=_IN_MEMORY)
        self._zip = zipfile.ZipFile(self._file, "w", zipfile.ZIP_DEFLATED)

    def add(self, name: str, contents: str | bytes) -> None:
        self._zip.writestr(name, contents)

    def stream(self) -> Iterator[bytes]:
        self._zip.close()
        self._file.seek(0)
        try:
            while chunk := self._file.read(64 * 1024):
                yield chunk
        finally:
            self._file.close()


def _file_name(path: str, row_id: str) -> str:
    """`<resource>/<random>_<name>` -> a name that is unique in the archive and safe to unpack."""
    name = path.rsplit("/", 1)[-1].split("_", 1)[-1]
    safe = "".join(c if c.isalnum() or c in " ._-()" else "-" for c in name).strip(" .") or "file"
    return f"{row_id[:8]} {safe}"


async def personal(db: SupabaseClient, profile: dict[str, Any]) -> Iterator[bytes]:
    """Everything about the caller themselves."""
    user_id = profile["id"]
    archive = _Archive()
    agreements = await _all(
        db, "legal_acceptances", {"select": "version,accepted_at,via", "order": "accepted_at.asc"}
    )
    role = profile.get("roles") or {}
    account = {
        "name": profile.get("full_name"),
        "email": profile.get("email"),
        "picture": profile.get("avatar_url"),
        "timezone": profile.get("timezone"),
        "workspace": (profile.get("organizations") or {}).get("name"),
        "role": role.get("name"),
        "created_at": profile.get("created_at"),
        "google_calendar_connected": bool(profile.get("google_refresh_token")),
        "wants_daily_brief": profile.get("wants_daily_brief"),
        "terms_agreed_to": agreements,
    }
    archive.add("account.json", json.dumps(account, indent=2, ensure_ascii=False, default=str))
    for name, table, column, order in (
        ("leads", "leads", "owner_id", "created_at.asc,id.asc"),
        ("opportunities", "opportunities", "owner_id", "created_at.asc,id.asc"),
        ("tasks", "tasks", "owner_id", "created_at.asc,id.asc"),
        ("meetings", "meetings", "owner_id", "scheduled_at.asc,id.asc"),
        ("activities", "activities", "performed_by", "performed_at.asc,id.asc"),
        ("calls started", "calls", "initiated_by", "created_at.asc,id.asc"),
        ("notifications", "notifications", "user_id", "created_at.asc,id.asc"),
    ):
        rows = await _all(db, table, {"select": "*", column: f"eq.{user_id}", "order": order})
        archive.add(f"{name}.csv", to_csv(rows))
    return archive.stream()


async def workspace(db: SupabaseClient) -> Iterator[bytes]:
    """Everything in the caller's workspace. Only for admins, who can see all of it."""
    archive = _Archive()
    files: list[tuple[str, str, str]] = []
    for name, (table, columns, order) in WORKSPACE_TABLES.items():
        rows = await _all(db, table, {"select": columns, "order": order})
        for row in rows:
            if table == "users":
                row["role"] = (row.pop("roles", None) or {}).get("name")
            if table in ("proposals", "voice_agent_documents") and row.get("file_url"):
                bucket = (
                    settings.proposals_bucket if table == "proposals" else settings.voice_kb_bucket
                )
                files.append((bucket, row["file_url"], _file_name(row["file_url"], str(row["id"]))))
        archive.add(f"{name}.csv", to_csv(rows))

    taken, left = 0, []
    for bucket, path, name in files:
        data = None
        if taken < _MAX_FILES_BYTES and not path.startswith(("http://", "https://")):
            data = await storage.download(bucket=bucket, path=path)
        if data is None:
            left.append(path)
            continue
        taken += len(data)
        archive.add(f"files/{name}", data)
    note = f"Exported on {datetime.now(timezone.utc):%Y-%m-%d %H:%M} UTC.\n"
    if left:
        note += "\nThese files are not included. Download them where they are attached:\n"
        note += "\n".join(left) + "\n"
    archive.add("read me.txt", note)
    return archive.stream()
