"""Opportunity and proposal endpoints."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, File, Form, Query, Response, UploadFile, status

from app.api.deps import CurrentUserDep, DbDep
from app.core.config import settings
from app.core.concurrency import IfMatchDep, set_etag, soft_delete_guarded, update_guarded
from app.core.pagination import Page, PageParamsDep
from app.domain.enums import LeadStage, OpportunityStatus, ProposalStatus
from app.schemas.common import AUTH_RESPONSES, ERROR_RESPONSES
from app.schemas.opportunities import (
    Opportunity,
    OpportunityDetail,
    OpportunitySummary,
    OpportunityUpdate,
    OpportunityWithLead,
    Proposal,
    ProposalCreate,
)
from app.services import leads as lead_service
from app.services import proposals as proposal_service
from app.services import storage

router = APIRouter(prefix="/opportunities", tags=["Opportunities"])

#: The dashboard's count of proposals without an answer goes by the same two.
_UNANSWERED = frozenset({ProposalStatus.SENT.value, ProposalStatus.UNDER_REVIEW.value})

_SUMMARY_COLUMNS = "id,lead_id,title,status,stage,quoted_value,currency,deal_probability,priority_score,updated_at,version"


@router.get(
    "",
    response_model=Page[OpportunityWithLead],
    summary="List opportunities",
    description="The Kanban board source: one opportunity per lead, with lead and company embedded.",
    responses=AUTH_RESPONSES,
)
async def list_opportunities(
    db: DbDep,
    page: PageParamsDep,
    stage: Annotated[LeadStage | None, Query(description="Exact pipeline stage.")] = None,
    opportunity_status: Annotated[
        OpportunityStatus | None, Query(alias="status", description="Commercial status.")
    ] = None,
) -> Page[OpportunityWithLead]:
    params: dict[str, str] = {
        "select": "*,leads(*,companies(*)),proposals(status)",
        "order": "updated_at.desc,id.desc",
        "limit": str(page.limit),
        "offset": str(page.offset),
    }
    if stage:
        params["stage"] = f"eq.{stage.value}"
    if opportunity_status:
        params["status"] = f"eq.{opportunity_status.value}"

    result = await db.select("opportunities", params=params, count=True)
    return Page.build([_board_row(o) for o in result.rows], page, result.count)


def _board_row(row: dict[str, Any]) -> OpportunityWithLead:
    waiting = any(p.get("status") in _UNANSWERED for p in row.get("proposals") or [])
    return OpportunityWithLead.model_validate({**row, "awaiting_answer": waiting})


@router.get(
    "/by-lead/{lead_id}",
    response_model=OpportunitySummary,
    summary="Get the opportunity for a lead",
    description=(
        "The lead's currently active pursuit, as a light projection for deep links. Use "
        "`GET /leads/{lead_id}/opportunities` for the full history."
    ),
    responses=ERROR_RESPONSES,
)
async def get_opportunity_by_lead(lead_id: str, db: DbDep) -> OpportunitySummary:
    """The lead's active pursuit. A lead may have several over time; at most one is active."""
    result = await db.select(
        "opportunities",
        params={
            "select": _SUMMARY_COLUMNS,
            "lead_id": f"eq.{lead_id}",
            "status": "eq.active",
            "order": "created_at.desc,id.desc",
            "limit": "1",
        },
    )
    return OpportunitySummary.model_validate(result.one("Opportunity"))


@router.get(
    "/{opportunity_id}",
    response_model=OpportunityDetail,
    summary="Get an opportunity",
    description="Includes the full versioned proposal history.",
    responses=ERROR_RESPONSES,
)
async def get_opportunity(
    opportunity_id: str, db: DbDep, response: Response
) -> OpportunityDetail:
    result = await db.select(
        "opportunities",
        params={"select": "*,proposals(*)", "id": f"eq.{opportunity_id}"},
    )
    row = result.one("Opportunity")
    set_etag(response, row)
    return OpportunityDetail.model_validate(row)


@router.patch(
    "/{opportunity_id}",
    response_model=Opportunity,
    summary="Update an opportunity",
    description="Stage and commercial changes here propagate to the lead via a database trigger.",
    responses=ERROR_RESPONSES,
)
async def update_opportunity(
    opportunity_id: str,
    body: OpportunityUpdate,
    db: DbDep,
    response: Response,
    if_match: IfMatchDep,
) -> Opportunity:
    changes = OpportunityUpdate.model_validate(body.changes()).model_dump(
        exclude_unset=True, mode="json"
    )
    if not changes:
        result = await db.select(
            "opportunities", params={"select": "*", "id": f"eq.{opportunity_id}"}
        )
        row = result.one("Opportunity")
        set_etag(response, row)
        return Opportunity.model_validate(row)

    row = await update_guarded(
        db,
        "opportunities",
        record_id=opportunity_id,
        changes=changes,
        if_match=if_match,
        what="Opportunity",
    )

    # Value, probability and stage all feed the priority score, so recompute when they move.
    if {"quoted_value", "currency", "deal_probability", "stage", "score_override"} & set(changes):
        row = await lead_service.sync_opportunity_score(db, row)

    set_etag(response, row)
    return Opportunity.model_validate(row)


# --- Proposals -----------------------------------------------------------------


@router.get(
    "/{opportunity_id}/proposals",
    response_model=Page[Proposal],
    summary="List proposal versions",
    responses=ERROR_RESPONSES,
)
async def list_proposals(
    opportunity_id: str, db: DbDep, page: PageParamsDep
) -> Page[Proposal]:
    result = await db.select(
        "proposals",
        params={
            "select": "*",
            "opportunity_id": f"eq.{opportunity_id}",
            "order": "version.desc,id.desc",
            "limit": str(page.limit),
            "offset": str(page.offset),
        },
        count=True,
    )
    # file_url holds an object path in a private bucket; sign it per response so the link the
    # client gets is readable but expires.
    proposals = [Proposal.model_validate(p) for p in result.rows]
    for proposal in proposals:
        proposal.file_url = await storage.signed_url(
            bucket=settings.proposals_bucket, path=proposal.file_url or "", filename=proposal.title
        )
    return Page.build(proposals, page, result.count)


@router.post(
    "/{opportunity_id}/proposals",
    response_model=Proposal,
    status_code=status.HTTP_201_CREATED,
    summary="Create the next proposal version",
    description="The version number is allocated server-side; concurrent submissions are retried.",
    responses=ERROR_RESPONSES,
)
async def create_proposal(
    opportunity_id: str,
    body: ProposalCreate,
    db: DbDep,
    user: CurrentUserDep,
    response: Response,
) -> Proposal:
    created = await proposal_service.create_version(
        db, opportunity_id, body.model_dump(exclude_none=True, mode="json"), created_by=user.sub
    )
    proposal = Proposal.model_validate(created)
    response.headers["Location"] = f"{router.prefix}/{opportunity_id}/proposals/{proposal.id}"
    return proposal


@router.post(
    "/{opportunity_id}/proposals/upload",
    response_model=Proposal,
    status_code=status.HTTP_201_CREATED,
    summary="Upload a proposal document",
    description="Stores the file in Supabase Storage, then records it as the next version.",
    responses=ERROR_RESPONSES,
)
async def upload_proposal(
    opportunity_id: str,
    db: DbDep,
    user: CurrentUserDep,
    file: Annotated[UploadFile, File(description="Proposal document (PDF or similar).")],
    title: Annotated[str, Form(min_length=1, max_length=200)],
) -> Proposal:
    version = await proposal_service.next_version(db, opportunity_id)
    data = await file.read()
    stored_path = await proposal_service.upload_file(
        opportunity_id=opportunity_id,
        version=version,
        filename=file.filename or "proposal",
        content_type=file.content_type,
        data=data,
    )
    created = await proposal_service.create_version(
        db,
        opportunity_id,
        {"title": title, "file_url": stored_path, "status": "draft"},
        created_by=user.sub,
    )
    proposal = Proposal.model_validate(created)
    proposal.file_url = await storage.signed_url(
        bucket=settings.proposals_bucket, path=stored_path, filename=title
    )
    return proposal


@router.delete(
    "/{opportunity_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an opportunity",
    description=(
        "A soft delete, for a pursuit opened by mistake. To record one that ended, set its "
        "status to won or lost instead -- that keeps it in the pipeline history."
    ),
    responses=ERROR_RESPONSES,
)
async def delete_opportunity(
    opportunity_id: str, db: DbDep, if_match: IfMatchDep
) -> Response:
    await soft_delete_guarded(
        db, "opportunities", record_id=opportunity_id, if_match=if_match, what="Opportunity"
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
