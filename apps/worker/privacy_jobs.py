"""Deleting for real: closed workspaces, what lives in other systems, and what is too old.

The database decides what has to go (see the functions in the legal_safety migration); these jobs
only set it off and carry out what the database cannot reach. For that it leaves notes in
``erasures``, written in the same transaction that deletes the rows, so nothing is forgotten when
Storage or the voice platform happens to be down: a note stays until its deletion has worked.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Callable

import httpx

from env import ENV
from supabase_admin import SupabaseAdmin

log = logging.getLogger(__name__)

#: Notes handled in one run. The job runs every ten minutes, so a backlog still clears quickly.
BATCH = 200
#: Failures after which a note is reported as an error (and so to Sentry) instead of a warning.
LOUD_AFTER = 10
#: How long deleted records can be restored. The privacy policy and the app say the same.
RESTORABLE_DAYS = 30
#: Rounds of 500 in one night, so that a first run over years of data cannot take all day.
MAX_ROUNDS = 40


class NotSetUp(Exception):
    """This deployment has no access to the system in question, so trying again is pointless
    until someone changes that. The note stays, but does not count as failed."""


def _delete(url: str, headers: dict[str, str], *, json_body: Any = None) -> None:
    """DELETE that is happy when the thing is already gone."""
    response = httpx.request("DELETE", url, headers=headers, json=json_body, timeout=60.0)
    if response.status_code < 400 or response.status_code == 404:
        return
    # Storage answers 400 and puts the 404 into the body.
    if response.status_code == 400 and "not_found" in response.text:
        return
    raise RuntimeError(f"{response.status_code}: {response.text[:200]}")


def _service_headers() -> dict[str, str]:
    key = ENV.supabase_service_role_key
    return {"apikey": key, "Authorization": f"Bearer {key}"}


def _file(bucket: str) -> Callable[[str], None]:
    def delete(path: str) -> None:
        # Rows from before Storage was private hold a whole address instead of a path.
        path = path.split(f"/{bucket}/", 1)[-1] if path.startswith("http") else path
        base = ENV.supabase_url.rstrip("/")
        _delete(f"{base}/storage/v1/object/{bucket}/{path}", _service_headers())

    return delete


def _sign_in(user_id: str) -> None:
    base = ENV.supabase_url.rstrip("/")
    _delete(
        f"{base}/auth/v1/admin/users/{user_id}",
        _service_headers(),
        json_body={"should_soft_delete": False},
    )


def _voice(kind: str) -> Callable[[str], None]:
    def delete(ref: str) -> None:
        if not ENV.voice_platform_api_key:
            raise NotSetUp("VOICE_PLATFORM_API_KEY is not set on the worker")
        _delete(
            f"{ENV.voice_platform_api_base.rstrip('/')}/{kind}/{ref}",
            {"Authorization": f"Bearer {ENV.voice_platform_api_key}"},
        )

    return delete


def _vectors(organization_id: str) -> None:
    if not ENV.ai_enabled:
        raise NotSetUp("AI_ENABLED is off on the worker")
    from dracara_ai import vector_store

    async def work() -> None:
        # The client belongs to one event loop, and each task run has its own.
        vector_store.reset_qdrant_client()
        try:
            await vector_store.delete_organization(organization_id=organization_id)
        finally:
            vector_store.reset_qdrant_client()

    asyncio.run(work())


def _handlers() -> dict[str, Callable[[str], None]]:
    return {
        "proposal_file": _file(ENV.proposals_bucket),
        "voice_document": _file(ENV.voice_kb_bucket),
        "voice_call": _voice("call"),
        "voice_assistant": _voice("assistant"),
        "voice_number": _voice("phone-number"),
        "vectors": _vectors,
        "auth_user": _sign_in,
    }


def run_delete_workspaces(sb: SupabaseAdmin) -> str:
    rows = sb.request(
        "GET",
        "/organizations",
        params={"select": "id", "deletion_requested_at": "not.is.null", "limit": "20"},
    ) or []
    done = 0
    for row in rows:
        try:
            sb.request("POST", "/rpc/purge_organization", json_body={"p_org": row["id"]})
            done += 1
        except Exception:
            # One that cannot be deleted must not keep the others waiting.
            log.exception("workspace deletion failed org=%s", row["id"])
    return f"deleted:{done}/{len(rows)}"


def run_delete_elsewhere(sb: SupabaseAdmin) -> str:
    notes = sb.request(
        "GET",
        "/erasures",
        params={"select": "id,kind,ref,attempts", "order": "attempts.asc,id.asc", "limit": str(BATCH)},
    ) or []
    handlers = _handlers()
    done = waiting = failed = 0
    for note in notes:
        this = {"id": f"eq.{note['id']}"}
        try:
            handlers[note["kind"]](note["ref"])
        except NotSetUp as exc:
            waiting += 1
            log.info("cannot delete %s yet: %s", note["kind"], exc)
            continue
        except Exception as exc:
            failed += 1
            attempts = int(note.get("attempts") or 0) + 1
            level = logging.ERROR if attempts >= LOUD_AFTER else logging.WARNING
            log.log(level, "deleting %s failed, attempt %s: %s", note["kind"], attempts, exc)
            sb.request(
                "PATCH",
                "/erasures",
                params=this,
                json_body={"attempts": attempts, "last_error": str(exc)[:500]},
                prefer="return=minimal",
            )
            continue
        sb.request("DELETE", "/erasures", params=this, prefer="return=minimal")
        done += 1
    if waiting:
        log.warning("%s things to delete are waiting for a setting on the worker", waiting)
    return f"deleted:{done} failed:{failed} waiting:{waiting}"


def _until_done(sb: SupabaseAdmin, function: str, body: dict[str, Any]) -> int:
    """Call a function that works in batches until it has nothing left to do."""
    total = 0
    for _ in range(MAX_ROUNDS):
        count = int(sb.request("POST", f"/rpc/{function}", json_body=body) or 0)
        total += count
        if count == 0:
            break
    return total


def run_apply_retention(sb: SupabaseAdmin) -> str:
    calls = _until_done(sb, "expire_call_content", {"p_limit": 500})
    records = _until_done(
        sb, "purge_deleted_records", {"p_days": RESTORABLE_DAYS, "p_limit": 500}
    )
    sb.request("POST", "/rpc/prune_history", json_body={})
    return f"recordings:{calls} records:{records}"
