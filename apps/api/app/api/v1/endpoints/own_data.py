"""What people can do with their own data, and admins with their workspace's.

Kept apart from the profile and organization routes, whose queries must keep working while a
deployment has not applied the legal_safety migration yet.
"""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Request, Response, status
from fastapi.responses import StreamingResponse

from app.api.deps import AdminDbDep, AdminDep, DbDep, ProfileDep
from app.core.errors import UnprocessableError
from app.core.rate_limit import limiter
from app.schemas.common import ERROR_RESPONSES
from app.schemas.legal import (
    AccountDeletion,
    CallRules,
    CallRulesUpdate,
    Departure,
    Preferences,
    PreferencesUpdate,
    WorkspaceDeletion,
    WorkspaceDeletionResult,
)
from app.services import accounts, exports

router = APIRouter(tags=["Your data"])

_ZIP = {200: {"content": {"application/zip": {"schema": {"type": "string", "format": "binary"}}}}}
_RULES = (
    "ai_call_hours_start,ai_call_hours_end,call_retention_days,ai_calls_in_limit,ai_calls_out_limit"
)


def _zip(parts, name: str) -> StreamingResponse:
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return StreamingResponse(
        parts,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{name}-{day}.zip"',
            "Cache-Control": "no-store",
        },
    )


# --- The caller ------------------------------------------------------------------------------


@router.get(
    "/auth/me/preferences",
    response_model=Preferences,
    summary="Read which emails the caller wants",
    responses=ERROR_RESPONSES,
)
async def read_preferences(profile: ProfileDep) -> Preferences:
    return Preferences(wants_daily_brief=bool(profile.get("wants_daily_brief", True)))


@router.patch(
    "/auth/me/preferences",
    response_model=Preferences,
    summary="Choose which emails to get",
    responses=ERROR_RESPONSES,
)
async def update_preferences(
    body: PreferencesUpdate, profile: ProfileDep, db: DbDep
) -> Preferences:
    changes = {k: v for k, v in body.changes().items() if v is not None}
    if changes:
        result = await db.update("users", {"id": f"eq.{profile['id']}"}, changes)
        profile = result.one("Profile")
    return Preferences(wants_daily_brief=bool(profile.get("wants_daily_brief", True)))


@router.get(
    "/auth/me/export",
    response_class=StreamingResponse,
    summary="Download everything about the caller",
    description="A ZIP file with the account as JSON and the caller's records as CSV.",
    responses={**ERROR_RESPONSES, **_ZIP},
)
@limiter.limit("5/hour")
async def export_own(request: Request, profile: ProfileDep, db: DbDep) -> StreamingResponse:
    return _zip(await exports.personal(db, profile), "my-dracara-data")


@router.get(
    "/auth/me/departure",
    response_model=Departure,
    summary="What deleting the caller's account would mean",
    responses=ERROR_RESPONSES,
)
async def read_departure(profile: ProfileDep, admin_db: AdminDbDep) -> Departure:
    standing = await accounts.departure(admin_db, profile)
    return Departure(
        alone=standing.alone, last_admin=standing.last_admin, heir_name=standing.heir_name
    )


@router.post(
    "/auth/me/delete",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete the caller's account",
    description=(
        "Needs the password. Leads, deals and tasks go to the longest-serving admin. Refused with "
        "`only_person` or `last_admin` when nobody could take over."
    ),
    responses=ERROR_RESPONSES,
)
@limiter.limit("5/minute")
async def delete_own(
    request: Request,
    response: Response,
    body: AccountDeletion,
    profile: ProfileDep,
    admin_db: AdminDbDep,
) -> Response:
    if str(body.email).lower() != str(profile.get("email") or "").lower():
        raise UnprocessableError("That is not the email address of this account", code="wrong_email")
    await accounts.confirm_password(profile["email"], body.password)
    await accounts.delete_account(admin_db, profile)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- The workspace ---------------------------------------------------------------------------


@router.get(
    "/organizations/me/export",
    response_class=StreamingResponse,
    summary="Download the whole workspace",
    description="Requires full access. A ZIP file with a CSV per kind of record, and the files.",
    responses={**ERROR_RESPONSES, **_ZIP},
)
@limiter.limit("5/hour")
async def export_workspace(request: Request, db: DbDep, _admin: AdminDep) -> StreamingResponse:
    return _zip(await exports.workspace(db), "dracara-workspace")


@router.post(
    "/organizations/me/delete",
    response_model=WorkspaceDeletionResult,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Delete the whole workspace",
    description=(
        "Requires full access, the workspace's name and the caller's password. Cancels the plan, "
        "locks everyone out at once, and has the data deleted right after. Cannot be undone."
    ),
    responses=ERROR_RESPONSES,
)
@limiter.limit("5/minute")
async def delete_workspace(
    request: Request,
    response: Response,
    body: WorkspaceDeletion,
    admin: AdminDep,
    admin_db: AdminDbDep,
) -> WorkspaceDeletionResult:
    name = str((admin.get("organizations") or {}).get("name") or "").strip()
    if body.name.strip().casefold() != name.casefold():
        raise UnprocessableError("That is not the name of this workspace", code="wrong_name")
    await accounts.confirm_password(admin["email"], body.password)
    await accounts.close_workspace(admin_db, admin)
    return WorkspaceDeletionResult(accepted=True)


@router.get(
    "/organizations/me/call-rules",
    response_model=CallRules,
    summary="When and how much AI agents may call, and how long recordings are kept",
    responses=ERROR_RESPONSES,
)
async def read_call_rules(profile: ProfileDep, db: DbDep) -> CallRules:
    result = await db.select(
        "organizations", params={"select": _RULES, "id": f"eq.{profile['organization_id']}"}
    )
    return _rules(result.one("Organization"))


@router.patch(
    "/organizations/me/call-rules",
    response_model=CallRules,
    summary="Change the calling hours, the monthly limits or how long recordings are kept",
    description=(
        "Requires full access. Hours are in the time zone of the person called and cannot go "
        "beyond 8:00 to 21:00. At a limit, agents stop calling, and incoming calls go to the "
        "agent's handoff number or are turned away. Recordings that are already older than a new limit are deleted "
        "the following night."
    ),
    responses=ERROR_RESPONSES,
)
async def update_call_rules(
    body: CallRulesUpdate, admin: AdminDep, admin_db: AdminDbDep
) -> CallRules:
    sent = body.changes()
    names = {
        "hours_start": "ai_call_hours_start",
        "hours_end": "ai_call_hours_end",
        "retention_days": "call_retention_days",
        "calls_in_limit": "ai_calls_in_limit",
        "calls_out_limit": "ai_calls_out_limit",
    }
    # Null means "no limit", and nothing at all for the hours.
    changes = {
        names[k]: v for k, v in sent.items() if v is not None or not k.startswith("hours_")
    }
    where = {"id": f"eq.{admin['organization_id']}"}
    if not changes:
        result = await admin_db.select("organizations", params={"select": _RULES, **where})
    else:
        # Service role, as for the workspace's name: organizations has no UPDATE policy.
        result = await admin_db.update("organizations", {**where, "select": _RULES}, changes)
    return _rules(result.one("Organization"))


def _rules(row: dict) -> CallRules:
    return CallRules(
        hours_start=row["ai_call_hours_start"],
        hours_end=row["ai_call_hours_end"],
        retention_days=row.get("call_retention_days"),
        calls_in_limit=row.get("ai_calls_in_limit"),
        calls_out_limit=row.get("ai_calls_out_limit"),
    )
