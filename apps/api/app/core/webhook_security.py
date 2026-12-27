"""Authenticating inbound webhooks: the voice platform and the billing provider.

The two providers do this differently, and the difference is not ours to choose. Dodo signs the
body (Standard Webhooks, below). Vapi sends a static shared secret in a header -- it has no
body-signing scheme, so there is nothing to verify against the payload.

No Supabase JWT exists for these calls -- the caller is an external service, not a logged-in
user (see app/api/v1/endpoints/voice_webhooks.py, which deliberately declares no auth
dependency). This is the only thing standing between an attacker and forging call/tool-call
events, so a missing or wrong secret must fail closed.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import time

from app.core.config import settings


def verify_platform_secret(secret_header: str | None) -> bool:
    """The shared secret Vapi sends back on every callback to our server URL.

    Vapi attaches it as a header we configure on the assistant's ``server.headers`` (see
    voice_platform.create_assistant); the dashboard equivalent is a Bearer-Token credential
    with the header name ``X-Vapi-Secret`` and the prefix turned off. This was previously
    written as an HMAC of the request body against ``X-Vapi-Signature``, which Vapi does not
    send -- so every callback was rejected and the whole bridge was silently dead.

    A static secret is weaker than a body signature: it does not bind to the payload, so a
    captured request can be replayed. That is what the vendor offers, so the compensating
    control is elsewhere -- every handler re-resolves the call and the organization from our
    own database rather than trusting the payload (see voice_webhooks), which bounds what a
    replayed or forged body can do to re-running work we already did.

    Compared in constant time, and fails closed when either side is missing.
    """
    secret = settings.voice_platform_webhook_secret
    if not secret or not secret_header:
        return False
    return hmac.compare_digest(secret.strip(), secret_header.strip())


def worker_token() -> str:
    """What the worker shows to be let in (see apps/worker/worker_app.py). Derived from the service
    role key, which both have anyway, so that there is no further secret to set up, and so that the
    key itself never travels."""
    key = settings.supabase_service_role_key.strip().encode()
    return hmac.new(key, b"crm-lite worker tick", hashlib.sha256).hexdigest()


def verify_worker_token(token: str | None) -> bool:
    if not settings.supabase_service_role_key or not token:
        return False
    return hmac.compare_digest(worker_token(), token.strip())


#: How far a Standard Webhooks timestamp may drift from our clock before the delivery is
#: refused. Bounds how long a captured request stays replayable.
STANDARD_WEBHOOK_TOLERANCE_SECONDS = 5 * 60


def verify_standard_webhook(
    raw_body: bytes,
    *,
    webhook_id: str | None,
    webhook_timestamp: str | None,
    webhook_signature: str | None,
    secret: str,
    now: float | None = None,
) -> bool:
    """Standard Webhooks (https://www.standardwebhooks.com), as Dodo Payments signs them.

    The signed content is ``"{id}.{timestamp}.{body}"``; the key is the base64 part of a
    ``whsec_``-prefixed secret; the header is a space-separated list of ``v1,<base64 sig>``
    entries (several during a secret rotation), any one of which may match. Fails closed on a
    missing secret, a missing header, or a timestamp outside the tolerance window.
    """
    if not secret or not webhook_id or not webhook_timestamp or not webhook_signature:
        return False
    try:
        timestamp = int(webhook_timestamp)
    except ValueError:
        return False
    current = time.time() if now is None else now
    if abs(current - timestamp) > STANDARD_WEBHOOK_TOLERANCE_SECONDS:
        return False

    encoded_key = secret[len("whsec_"):] if secret.startswith("whsec_") else secret
    try:
        key = base64.b64decode(encoded_key)
    except (binascii.Error, ValueError):
        return False

    signed = webhook_id.encode("utf-8") + b"." + webhook_timestamp.encode("utf-8") + b"." + raw_body
    expected = base64.b64encode(hmac.new(key, signed, hashlib.sha256).digest()).decode("ascii")
    for entry in webhook_signature.split():
        version, _, signature = entry.partition(",")
        if version == "v1" and hmac.compare_digest(expected, signature):
            return True
    return False
