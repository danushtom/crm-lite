"""The terms, the privacy policy and the data processing agreement, and who agreed to them.

The texts ship as Markdown in ``app/legal_texts`` and are filled in from the settings, so that
what they say about this deployment is true: a line that starts with ``{{?feature}}`` is only
shown when that feature is configured, and the list of companies that get at the data is built
from what is actually switched on. Nothing is published until the operator has said who they
are -- a privacy policy that names nobody is worse than none.

Two things are kept as proof: every wording ever shown (``legal_texts``), and which version each
user agreed to (``legal_acceptances``, also written by ``handle_new_user()`` at signup).
"""

from __future__ import annotations

import hashlib
import logging
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from dracara_billing import TRIAL_CALL_MINUTES, TRIAL_DAYS

from app.core.config import Settings, settings
from app.core.errors import ConflictError, NotFoundError
from app.db.supabase import SupabaseAdminClient

logger = logging.getLogger(__name__)

PRODUCT = "CRM Lite"
#: Mirrors the column default in the legal_safety migration.
DEFAULT_RETENTION_DAYS = 180

_TEXTS = Path(__file__).resolve().parents[1] / "legal_texts"
_CONDITION = re.compile(r"^\{\{\?(\w+)\}\}")


@dataclass(frozen=True, slots=True)
class LegalTexts:
    version: str
    terms: str
    privacy: str
    processing: str

    @property
    def id(self) -> str:
        """Identifies exactly these words."""
        whole = "\n---\n".join((self.terms, self.privacy, self.processing))
        return hashlib.sha256(whole.encode("utf-8")).hexdigest()


def _features(config: Settings) -> dict[str, bool]:
    return {
        "billing": config.billing_configured,
        "google": bool(config.google_client_id),
        "sentry": bool(config.sentry_dsn),
        "ai": config.ai_configured,
        "apps": config.mcp_enabled,
        "research": config.research_configured,
    }


def helpers(config: Settings) -> list[str]:
    """Every company that gets at the data in this deployment, as far as the settings show it."""
    found = ["Supabase (database, sign-in and files)"]
    if config.ai_configured:
        found.append("OpenAI (AI features)")
    if config.research_configured:
        found.append("Exa (research on companies; gets their name and website only)")
    if config.voice_platform_api_key:
        found.append("Vapi (AI phone calls)")
    if config.twilio_account_sid:
        found.append("Twilio (phone lines)")
    if config.google_client_id:
        found.append("Google (calendar, for those who connect it)")
    if config.billing_configured:
        found.append("Dodo Payments (payments)")
    if config.sentry_dsn:
        found.append("Sentry (error reports)")
    found += [h.strip() for h in config.legal_helpers.split(";") if h.strip()]
    return found


def _fill(text: str, config: Settings) -> str:
    features = _features(config)
    lines = []
    for line in text.splitlines():
        condition = _CONDITION.match(line)
        if condition:
            if not features[condition.group(1)]:
                continue
            line = line[condition.end() :]
        lines.append(line)
    values = {
        "product": PRODUCT,
        "name": config.legal_name,
        "address": config.legal_address,
        "email": config.legal_email,
        "country": config.legal_country,
        "officer": config.legal_officer or config.legal_name,
        "site": config.web_app_origin,
        "helpers": "\n".join(f"  - {h}" for h in helpers(config)),
        "trial_days": str(TRIAL_DAYS),
        "trial_minutes": str(TRIAL_CALL_MINUTES),
        "retention_days": str(DEFAULT_RETENTION_DAYS),
    }
    # A single pass, so that a value containing braces is never taken for another blank.
    return re.sub(r"\{\{(\w+)\}\}", lambda m: values[m.group(1)], "\n".join(lines)).strip()


def _read(name: str, config: Settings) -> str:
    own = Path(config.legal_dir) / name if config.legal_dir else None
    path = own if own and own.exists() else _TEXTS / name
    return _fill(path.read_text(encoding="utf-8"), config)


def render(config: Settings) -> LegalTexts | None:
    """The texts as they apply now, or None while the operator has not said who they are."""
    if not config.legal_configured:
        return None
    return LegalTexts(
        version=config.legal_version.isoformat(),
        terms=_read("terms.md", config),
        privacy=_read("privacy.md", config),
        processing=_read("processing.md", config),
    )


@lru_cache(maxsize=1)
def current() -> LegalTexts | None:
    return render(settings)


async def keep(admin_db: SupabaseAdminClient, texts: LegalTexts) -> None:
    """Store the wording once, to be able to show later what people agreed to."""
    await admin_db.request(
        "POST",
        "/legal_texts",
        params={"on_conflict": "id"},
        json_body={
            "id": texts.id,
            "version": texts.version,
            "terms": texts.terms,
            "privacy": texts.privacy,
            "processing": texts.processing,
        },
        prefer="resolution=ignore-duplicates,return=minimal",
    )


async def needs_agreement(admin_db: SupabaseAdminClient, user_id: str) -> bool:
    texts = current()
    if texts is None:
        return False
    result = await admin_db.select(
        "legal_acceptances",
        params={"select": "id", "user_id": f"eq.{user_id}", "version": f"eq.{texts.version}"},
    )
    return result.first() is None


async def agree(admin_db: SupabaseAdminClient, *, profile: dict, version: str) -> None:
    texts = current()
    if texts is None:
        raise NotFoundError("There are no terms to agree to")
    if version != texts.version:
        raise ConflictError(
            "The terms have changed since this page was opened. Reload it to read them.",
            code="terms_changed",
        )
    await keep(admin_db, texts)
    await admin_db.request(
        "POST",
        "/legal_acceptances",
        params={"on_conflict": "user_id,version"},
        json_body={
            "user_id": profile["id"],
            "organization_id": profile["organization_id"],
            "version": texts.version,
            "text_id": texts.id,
            "via": "app",
        },
        prefer="resolution=ignore-duplicates,return=minimal",
    )
