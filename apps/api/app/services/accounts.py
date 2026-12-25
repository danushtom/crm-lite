"""Leaving: deleting one account, and closing a whole workspace.

The work on our own rows happens in the database (see the legal_safety migration), so that it is
done as a whole or not at all. What is left here is what the database cannot do: making sure it
is really them, telling the billing provider, and removing the sign-in.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

import httpx

from app.api.deps import is_full_access
from app.core.config import settings
from app.core.errors import (
    ConflictError,
    ForbiddenError,
    NotConfiguredError,
    ServiceUnavailableError,
    UpstreamError,
)
from app.db.supabase import SupabaseAdminClient, get_http_client
from app.services import billing

logger = logging.getLogger(__name__)


def _service_headers() -> dict[str, str]:
    key = settings.supabase_service_role_key
    if not key:
        raise ServiceUnavailableError("SUPABASE_SERVICE_ROLE_KEY is not configured")
    return {"apikey": key, "Authorization": f"Bearer {key}"}


async def confirm_password(email: str, password: str) -> None:
    """Refuse unless this is the account's password.

    A stolen session, or a colleague at an unlocked screen, must not be enough to delete
    everything. Supabase has no endpoint that only checks a password, so this signs in and out.
    """
    client = get_http_client()
    headers = {"apikey": settings.supabase_anon_key, "Content-Type": "application/json"}
    try:
        response = await client.post(
            f"{settings.auth_base_url}/token",
            params={"grant_type": "password"},
            headers=headers,
            json={"email": email, "password": password},
        )
    except httpx.HTTPError as exc:
        raise ServiceUnavailableError("The authentication service is unreachable") from exc
    if response.status_code == 429:
        raise ForbiddenError("Too many attempts. Wait a few minutes.", code="too_many_attempts")
    if response.status_code >= 500:
        raise UpstreamError("The authentication service returned an error")
    if response.status_code >= 400:
        raise ForbiddenError("That is not your password", code="wrong_password")

    token = (response.json() or {}).get("access_token")
    if token:
        try:
            await client.post(
                f"{settings.auth_base_url}/logout",
                params={"scope": "local"},
                headers={**headers, "Authorization": f"Bearer {token}"},
            )
        except httpx.HTTPError:
            # The extra session ends by itself, and with the account anyway.
            logger.info("could not end the session that a password check started")


@dataclass(frozen=True, slots=True)
class Departure:
    alone: bool
    last_admin: bool
    heir_name: str | None


async def departure(admin_db: SupabaseAdminClient, profile: dict[str, Any]) -> Departure:
    """What deleting this account would mean. The database applies the same rules again."""
    result = await admin_db.select(
        "users",
        params={
            "select": "id,full_name,email,roles(grants_full_access)",
            "organization_id": f"eq.{profile['organization_id']}",
            "is_active": "eq.true",
            "order": "created_at.asc,id.asc",
        },
    )
    others = [u for u in result.rows if str(u["id"]) != str(profile["id"])]
    admins = [u for u in others if (u.get("roles") or {}).get("grants_full_access")]
    return Departure(
        alone=not others,
        last_admin=bool(others) and not admins and is_full_access(profile),
        heir_name=(admins[0].get("full_name") or admins[0].get("email")) if admins else None,
    )


async def _forget_google(refresh_token: str | None) -> None:
    """Take back our access to their calendar at Google. Best effort: we drop the token anyway."""
    if not refresh_token:
        return
    try:
        await get_http_client().post(
            "https://oauth2.googleapis.com/revoke", data={"token": refresh_token}
        )
    except httpx.HTTPError:
        logger.warning("could not revoke a google token")


async def delete_account(admin_db: SupabaseAdminClient, profile: dict[str, Any]) -> None:
    standing = await departure(admin_db, profile)
    if standing.alone:
        raise ConflictError(
            "You are the only person in this workspace. Delete the workspace instead.",
            code="only_person",
        )
    if standing.last_admin:
        raise ConflictError(
            "You are the last admin. Give someone else full access first.", code="last_admin"
        )
    await _forget_google(profile.get("google_refresh_token"))
    # Removing the sign-in is what sets off the rest: on_auth_user_deleted hands their work over
    # and takes their name out, in the same transaction.
    try:
        response = await get_http_client().request(
            "DELETE",
            f"{settings.auth_base_url}/admin/users/{profile['id']}",
            headers=_service_headers(),
            json={"should_soft_delete": False},
        )
    except httpx.HTTPError as exc:
        raise ServiceUnavailableError("The authentication service is unreachable") from exc
    if response.status_code >= 400 and response.status_code != 404:
        logger.error("account_delete_failed status=%s body=%s", response.status_code, response.text)
        raise UpstreamError("The account could not be deleted. Nothing was changed.")
    logger.info("account_deleted user=%s org=%s", profile["id"], profile["organization_id"])


async def close_workspace(admin_db: SupabaseAdminClient, profile: dict[str, Any]) -> None:
    """Stop charging, then lock everyone out. The worker deletes the data next."""
    organization_id = profile["organization_id"]
    result = await admin_db.select(
        "organization_subscriptions",
        params={"select": "*", "organization_id": f"eq.{organization_id}"},
    )
    subscription = result.first() or {}
    # First, and not best effort: afterwards nobody could sign in to stop the payments.
    if (
        subscription.get("dodo_subscription_id")
        and subscription.get("status") in billing.PAID_STATUSES
    ):
        if not settings.billing_configured:
            raise NotConfiguredError(
                "This workspace has a paid plan, but billing is not set up on this server, so the "
                "plan cannot be cancelled. Contact support."
            )
        await billing.cancel(subscription_id=subscription["dodo_subscription_id"])
    await admin_db.rpc("close_organization", {"p_org": organization_id})
    logger.warning("workspace_closed org=%s by=%s", organization_id, profile["id"])
