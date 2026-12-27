"""AI calls: waking the queue every minute, and reporting what calls cost.

The calls themselves are placed by the API (app/services/phone.py), which has the rules about who
may be called when. This worker only has the clock.
"""

from __future__ import annotations

import hashlib
import hmac
import logging
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from dracara_billing import CALL_USAGE_EVENT, parse_instant

from env import ENV
from supabase_admin import SupabaseAdmin

log = logging.getLogger(__name__)

#: Dodo takes up to 1,000 events at once.
BATCH = 500
#: Dodo refuses events older than an hour. One that had to wait longer is dated a moment ago, so
#: that it is billed late instead of never.
OLDEST = timedelta(minutes=50)


def worker_token() -> str:
    """The same as ``worker_token()`` in the API's webhook_security.py."""
    key = ENV.supabase_service_role_key.strip().encode()
    return hmac.new(key, b"crm-lite worker tick", hashlib.sha256).hexdigest()


def run_call_queue() -> str:
    response = httpx.post(
        f"{ENV.api_internal_url.rstrip('/')}/api/v1/voice-webhooks/tick",
        headers={"X-Worker-Token": worker_token()},
        # Placing a call takes a second or two, and one tick can place several.
        timeout=httpx.Timeout(110.0, connect=10.0),
    )
    response.raise_for_status()
    result = response.json()
    return f"placed:{result.get('placed', 0)} ended:{result.get('ended', 0)}"


def run_report_usage(sb: SupabaseAdmin, *, now: datetime | None = None) -> str:
    """Tells the payment provider how many minutes each customer was on the phone. Sent again until
    it has arrived; the id of the call makes sure that it counts once."""
    if not ENV.dodo_payments_api_key:
        return "skip:billing_not_configured"
    now = now or datetime.now(timezone.utc)
    rows = sb.request(
        "GET",
        "/call_usage",
        params={
            "select": "call_id,organization_id,direction,minutes,occurred_at",
            "reported_at": "is.null",
            "is_trial": "is.false",
            "order": "occurred_at.asc,call_id.asc",
            "limit": str(BATCH),
        },
    ) or []
    if not rows:
        return "reported:0"
    organizations = sorted({row["organization_id"] for row in rows})
    subscriptions = sb.request(
        "GET",
        "/organization_subscriptions",
        params={
            "select": "organization_id,dodo_customer_id",
            "organization_id": f"in.({','.join(organizations)})",
            "dodo_customer_id": "not.is.null",
        },
    ) or []
    customers = {s["organization_id"]: s["dodo_customer_id"] for s in subscriptions}

    events: list[dict[str, Any]] = []
    for row in rows:
        customer = customers.get(row["organization_id"])
        if customer is None:
            continue
        at = parse_instant(row["occurred_at"]) or now
        events.append(
            {
                "event_id": row["call_id"],
                "customer_id": customer,
                "event_name": CALL_USAGE_EVENT,
                "timestamp": (at if now - OLDEST < at <= now else now).isoformat(),
                # No numbers, names or words of the call.
                "metadata": {"minutes": row["minutes"], "direction": row["direction"]},
            }
        )
    without = [row["call_id"] for row in rows if row["organization_id"] not in customers]
    if without:
        # Nobody to bill. Set aside, so that they don't stand in front of the others forever.
        _mark(sb, without, {"reported_at": now.isoformat(), "report_error": "No customer at Dodo"})
    if events:
        try:
            response = httpx.post(
                f"{ENV.dodo_api_base}/events/ingest",
                headers={"Authorization": f"Bearer {ENV.dodo_payments_api_key}"},
                json={"events": events},
                timeout=60.0,
            )
            response.raise_for_status()
        except httpx.HTTPError as exc:
            _mark(sb, [e["event_id"] for e in events], {"report_error": str(exc)[:300]})
            raise
        _mark(sb, [e["event_id"] for e in events], {"reported_at": now.isoformat(), "report_error": None})
    return f"reported:{len(events)}"


def _mark(sb: SupabaseAdmin, call_ids: list[str], changes: dict[str, Any]) -> None:
    for start in range(0, len(call_ids), 100):
        sb.request(
            "PATCH",
            "/call_usage",
            params={"call_id": f"in.({','.join(call_ids[start:start + 100])})"},
            json_body=changes,
            prefer="return=minimal",
        )
