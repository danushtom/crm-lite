"""The terms and the privacy policy, for everyone, and agreeing to them.

``GET /legal`` is the one route here without a login, on purpose: people have to be able to read
what they agree to before they have an account, and so does anyone whose data a customer keeps.
"""

from __future__ import annotations

from fastapi import APIRouter, Request, Response, status

from app.api.deps import AdminDbDep, ProfileDep
from app.core.config import settings
from app.core.rate_limit import limiter
from app.schemas.common import AUTH_RESPONSES, ERROR_RESPONSES
from app.schemas.legal import LegalDocuments, TermsAgreement, TermsStatus
from app.services import legal

router = APIRouter(prefix="/legal", tags=["Legal"])


@router.get(
    "",
    response_model=LegalDocuments,
    summary="Read the terms, privacy policy and data processing agreement",
    description="Public. Also says who runs this deployment and how to reach them.",
)
@limiter.limit("60/minute")
async def read_legal(request: Request, response: Response) -> LegalDocuments:
    texts = legal.current()
    if texts is None:
        return LegalDocuments(published=False, signup_open=not settings.is_production)
    response.headers["Cache-Control"] = "public, max-age=300"
    return LegalDocuments(
        published=True,
        signup_open=True,
        version=texts.version,
        name=settings.legal_name,
        address=settings.legal_address,
        email=settings.legal_email,
        officer=settings.legal_officer or settings.legal_name,
        terms=texts.terms,
        privacy=texts.privacy,
        processing=texts.processing,
    )


@router.get(
    "/status",
    response_model=TermsStatus,
    summary="Whether the caller still has to agree to the current terms",
    responses=AUTH_RESPONSES,
)
async def read_status(profile: ProfileDep, admin_db: AdminDbDep) -> TermsStatus:
    texts = legal.current()
    if texts is None or not await legal.needs_agreement(admin_db, profile["id"]):
        return TermsStatus(must_agree=False, version=texts.version if texts else None)
    earlier = await admin_db.select(
        "legal_acceptances",
        params={"select": "id", "user_id": f"eq.{profile['id']}", "limit": "1"},
    )
    return TermsStatus(
        must_agree=True, version=texts.version, changed=earlier.first() is not None
    )


@router.post(
    "/agree",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Agree to the current terms",
    description=(
        "Stores the version, the exact text and the time. Refused with `terms_changed` when "
        "the version sent is not the current one."
    ),
    responses=ERROR_RESPONSES,
)
async def agree(body: TermsAgreement, profile: ProfileDep, admin_db: AdminDbDep) -> Response:
    await legal.agree(admin_db, profile=profile, version=body.version.isoformat())
    return Response(status_code=status.HTTP_204_NO_CONTENT)
