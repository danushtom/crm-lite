"""Terms, consent, and what people can do with their own data."""

from __future__ import annotations

from datetime import date

from pydantic import EmailStr, Field, model_validator

from app.schemas.common import APIModel, PatchModel, StrictAPIModel


class LegalDocuments(APIModel):
    """What applies on this deployment, for anyone to read."""

    published: bool = Field(description="False until the operator has said who they are.")
    signup_open: bool = Field(
        description="False in production while nothing is published: nobody should have to sign "
        "up without knowing with whom and on what terms."
    )
    version: date | None = Field(default=None, description="The day the texts are from.")
    name: str | None = None
    address: str | None = None
    email: str | None = None
    officer: str | None = Field(default=None, description="Who looks after complaints and privacy.")
    terms: str | None = Field(default=None, description="Markdown.")
    privacy: str | None = Field(default=None, description="Markdown.")
    processing: str | None = Field(default=None, description="Markdown.")


class TermsStatus(APIModel):
    must_agree: bool = Field(description="True when the caller has not agreed to the current version.")
    version: date | None = None
    changed: bool = Field(default=False, description="True when they agreed to an earlier version.")


class TermsAgreement(StrictAPIModel):
    version: date = Field(description="The version that was shown, from GET /legal.")


class Departure(APIModel):
    """What stands in the way of deleting the caller's account."""

    alone: bool = Field(description="Nobody else is in the workspace; it has to be deleted instead.")
    last_admin: bool = Field(description="Someone else has to get full access first.")
    heir_name: str | None = Field(
        default=None, description="Who takes over the caller's leads, deals and tasks."
    )


class AccountDeletion(StrictAPIModel):
    email: EmailStr = Field(description="The caller's own address, typed as a confirmation.")
    password: str = Field(min_length=1, max_length=512)


class WorkspaceDeletion(StrictAPIModel):
    name: str = Field(min_length=1, max_length=200, description="The workspace's name, as a confirmation.")
    password: str = Field(min_length=1, max_length=512)


class WorkspaceDeletionResult(APIModel):
    accepted: bool = Field(
        description="Everyone is locked out from now on. The worker deletes the data next."
    )


class Preferences(APIModel):
    wants_daily_brief: bool = Field(description="The morning email that admins get.")


class PreferencesUpdate(PatchModel):
    wants_daily_brief: bool | None = None


class CallRules(APIModel):
    hours_start: int = Field(description="First hour, in the time zone of the person called.")
    hours_end: int = Field(description="Calls start before this hour.")
    retention_days: int | None = Field(
        description="Days until recordings and transcripts are deleted. Null: they are kept."
    )
    calls_in_limit: int | None = Field(
        default=None, description="Incoming calls agents take in a calendar month (UTC). Null: no limit."
    )
    calls_out_limit: int | None = Field(
        default=None, description="Outgoing calls agents make in a calendar month (UTC). Null: no limit."
    )


class CallRulesUpdate(PatchModel):
    # The database enforces the same limits.
    hours_start: int | None = Field(default=None, ge=8, le=20)
    hours_end: int | None = Field(default=None, ge=9, le=21)
    retention_days: int | None = Field(default=None, ge=7, le=3650)
    calls_in_limit: int | None = Field(default=None, ge=0, le=1_000_000)
    calls_out_limit: int | None = Field(default=None, ge=0, le=1_000_000)

    @model_validator(mode="after")
    def _hours_make_sense(self) -> "CallRulesUpdate":
        sent = self.model_fields_set
        if ("hours_start" in sent) != ("hours_end" in sent):
            raise ValueError("Send both hours together")
        if self.hours_start is not None and self.hours_end is not None:
            if self.hours_start >= self.hours_end:
                raise ValueError("Calls have to end later than they start")
        return self
