"""Billing schemas: the organization's plan, the plan catalog, and checkout/portal actions."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import Field, model_validator

from app.schemas.common import APIModel, StrictAPIModel

PlanId = Literal["starter", "growth", "scale"]


class PlanInfo(APIModel):
    id: PlanId
    name: str
    price_per_seat_usd: int = Field(description="Monthly price of each person, for display.")
    ai_seat_usd: int = Field(
        description="What a person with an AI seat costs on top. 0 on a plan without AI."
    )
    features: list[str]
    description: str
    available: bool = Field(description="False when no Dodo product is configured for it.")


class CallUsage(APIModel):
    """One direction, in the current calendar month (UTC)."""

    calls: int = 0
    minutes: int = 0
    cents: int = Field(default=0, description="What they cost. Minutes in the trial are free.")
    trial_minutes: int = 0


class CallBilling(APIModel):
    cents_per_minute: int = Field(description="For every started minute, incoming or outgoing.")
    trial_minutes: int = Field(description="Minutes included in the whole trial.")
    incoming: CallUsage
    outgoing: CallUsage


class BillingOverview(APIModel):
    plan: Literal["trial", "starter", "growth", "scale"]
    status: str = Field(description="'trialing', or the subscription's status at Dodo Payments.")
    access: Literal["trial", "paid", "read_only"] = Field(
        description="What the organization can do right now. 'read_only' refuses every write."
    )
    features: list[str] = Field(description="Plan features currently unlocked.")
    trial_ends_at: datetime | None = None
    trial_days_left: int
    current_period_end: datetime | None = None
    cancel_at_period_end: bool = False
    seats: int | None = Field(default=None, description="Paid seats; null while trialing.")
    seat_limit: int = Field(description="Active users allowed right now.")
    seats_used: int = Field(description="Active users in the organization.")
    ai_seats: int | None = Field(default=None, description="Paid AI seats; null while trialing.")
    ai_seat_limit: int = Field(description="People who may have AI right now.")
    ai_seats_used: int = Field(description="People who have an AI seat.")
    has_ai_seat: bool = Field(description="Whether the caller may use AI and control agents.")
    calls: CallBilling | None = Field(
        default=None, description="This month's calls. Only for those who can manage billing."
    )
    has_subscription: bool
    can_manage: bool = Field(description="Whether the caller may change the plan.")
    configured: bool = Field(description="Whether billing is configured on this server.")
    plans: list[PlanInfo]


class _PlanChoice(StrictAPIModel):
    plan: PlanId
    seats: int = Field(ge=1, le=1000, description="Everyone who signs in.")
    ai_seats: int = Field(
        default=0,
        ge=0,
        le=1000,
        description="How many of them may use AI. At least 1 on a plan with AI, ignored on Starter.",
    )

    @model_validator(mode="after")
    def _ai_seats_fit(self) -> "_PlanChoice":
        if self.plan == "starter":
            self.ai_seats = 0
        elif self.ai_seats < 1:
            raise ValueError("choose at least one person who gets AI, or the Starter plan")
        if self.ai_seats > self.seats:
            raise ValueError("there can't be more AI seats than people")
        return self


class CheckoutRequest(_PlanChoice):
    pass


class CheckoutSession(APIModel):
    checkout_url: str


class ChangePlanRequest(_PlanChoice):
    pass


class ChangePlanResult(APIModel):
    accepted: bool = Field(
        description="The change was accepted by the billing provider. The plan shown by "
        "GET /billing updates when its confirming webhook arrives, usually within seconds."
    )


class PortalSession(APIModel):
    url: str


class WebhookAck(APIModel):
    received: bool
