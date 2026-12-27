/** Shared domain types — mirrors Supabase schema / API contracts */

export interface Role {
  id: string;
  name: string;
  grants_full_access: boolean;
  is_system: boolean;
  permissions: string[];
  user_count: number;
  /** Monotonic row version, returned as an ETag and sent back via If-Match. */
  version: number;
}

export type VoiceAgentDirection = "inbound" | "outbound" | "both";
export type CallDirection = "inbound" | "outbound";
export type CallStatus = "queued" | "ringing" | "in_progress" | "completed" | "failed" | "no_consent_blocked";

/** Mirrors dracara_ai.voice_script.GOALS. */
export type ScriptGoal =
  | "qualify"
  | "book_meeting"
  | "follow_up"
  | "reactivate"
  | "collect_info"
  | "support"
  | "custom";

/** Mirrors dracara_ai.voice_script.TONES. */
export type ScriptTone = "warm" | "direct" | "formal" | "upbeat";

/** Mirrors dracara_ai.voice_script.TOOL_BRIEFS. */
export type VoiceTool =
  | "get_lead_context"
  | "search_knowledge_base"
  | "check_consent"
  | "book_appointment"
  | "update_deal_stage"
  | "log_call_outcome";

/** Mirrors dracara_ai.voice_script.LEAD_FIELDS. */
export type LeadField =
  | "company_name"
  | "project_type"
  | "stage"
  | "tags"
  | "next_followup_date"
  | "last_contact_date"
  | "quoted_value"
  | "budget_range"
  | "timeline"
  | "pain_points"
  | "decision_makers"
  | "tech_stack"
  | "notes";

export interface ScriptQuestion {
  ask: string;
  why: string;
  required: boolean;
}

export interface ScriptObjection {
  objection: string;
  response: string;
}

/**
 * What an agent is for and how it should run the call. The source of truth for its behaviour:
 * `system_prompt` is compiled from this server-side and is read-only.
 */
export interface VoiceScript {
  goal: ScriptGoal;
  tone: ScriptTone;
  opening: string;
  talking_points: string[];
  questions: ScriptQuestion[];
  objections: ScriptObjection[];
  must: string[];
  never: string[];
  closing: string;
  handoff: string;
  extra: string;
  max_minutes: number | null;
}

/** What the agent may use mid-call. Enforced server-side, not just in the UI. */
export interface VoiceAgentDataAccess {
  tools: Partial<Record<VoiceTool, boolean>>;
  lead_fields: LeadField[];
}

export interface PriceItem {
  name: string;
  /** Amounts come as text, so that no cent is lost on the way. */
  list_price: string | number;
  /** The agent never goes below this, and is never told it. */
  lowest_price: string | number;
  includes: string;
}

export interface NegotiationRules {
  enabled: boolean;
  currency: string;
  items: PriceItem[];
  quote_discount_percent: number;
  may_give: string[];
  may_ask: string[];
}

/** Someone an admin shared an agent with. */
export interface AgentController {
  id: string;
  full_name: string;
  avatar_url: string | null;
  has_ai_seat: boolean;
}

export interface VoiceAgent {
  id: string;
  /** Internal label in the CRM, e.g. "Inbound receptionist". */
  name: string;
  /** The name the agent gives on the call. */
  persona_name: string;
  role_title: string;
  avatar_key: string;
  script: VoiceScript;
  data_access: VoiceAgentDataAccess;
  /** Compiled from `script`. Read-only. */
  system_prompt: string;
  direction: VoiceAgentDirection;
  voice_id: string | null;
  platform: string;
  platform_assistant_id: string | null;
  phone_number_id: string | null;
  disclosure_script: string;
  is_active: boolean;
  negotiation: NegotiationRules;
  /** Calls a month, both directions. Null: no limit of its own. */
  monthly_call_limit: number | null;
  handoff_number: string | null;
  controllers: AgentController[];
  /** Whether the person signed in may change it and call with it. */
  can_control: boolean;
  version: number;
}

export interface VoiceAgentTemplate {
  key: string;
  name: string;
  summary: string;
  persona_name: string;
  role_title: string;
  avatar_key: string;
  script: VoiceScript;
  data_access: VoiceAgentDataAccess;
}

export interface ScriptPreviewStep {
  label: string;
  detail: string;
  kind: "says" | "asks" | "does" | "guardrail";
}

export interface ScriptPreview {
  preview: ScriptPreviewStep[];
  disclosure_script: string;
  system_prompt: string;
}

export interface PhoneNumber {
  id: string;
  e164_number: string;
  provider: string;
  provider_number_sid: string | null;
  assigned_voice_agent_id: string | null;
  /** Whether calls to it reach the agents. */
  connected: boolean;
}

export interface VoiceAgentDocument {
  id: string;
  filename: string;
  file_url: string;
  content_type: string | null;
  created_at: string | null;
  /**
   * Knowledge-base indexing state. A document is stored whether or not it indexes, so these
   * distinguish "the agent can quote from this" from "this is just a file on the record".
   * `indexed_at` null with no `index_error` means it is queued for the worker's retry pass.
   */
  indexed_at: string | null;
  chunk_count: number | null;
  index_error: string | null;
}

export interface CallSummary {
  id: string;
  voice_agent_id: string;
  contact_id: string | null;
  lead_id: string | null;
  direction: CallDirection;
  status: CallStatus;
  to_number: string;
  from_number: string;
  started_at: string | null;
  ended_at: string | null;
  duration_seconds: number | null;
  outcome: string | null;
  created_at: string | null;
}

/** One round of haggling on a call. */
export interface CallOffer {
  item: string;
  currency: string;
  list_price: string;
  their_offer: string | null;
  our_offer: string | null;
  in_return: string | null;
  result: "countered" | "agreed" | "referred";
}

/** Someone an agent is going to call, or has called, from a form or a list. */
export interface WaitingCall {
  id: string;
  contact_id: string;
  contact_name: string;
  reason: "form" | "list";
  note: string | null;
  status: "waiting" | "calling" | "done" | "skipped" | "cancelled";
  due_at: string;
  attempts: number;
  detail: string | null;
  call_id: string | null;
}

export interface CallListResult {
  added: number;
  skipped: { contact_id: string; full_name: string; reason: string }[];
}

export interface Call extends CallSummary {
  offers: CallOffer[];
  recording_url: string | null;
  transcript: string | null;
  summary: string | null;
  suggested_next_action: string | null;
  /** Set once recording and transcript were deleted, after the workspace's own limit. */
  content_deleted_at?: string | null;
}

export type LeadStage =
  | "prospect"
  | "contacting"
  | "discovery_scheduled"
  | "requirements_gathering"
  | "solution_design"
  | "proposal_sent"
  | "negotiation"
  | "won"
  | "delivery_transition"
  | "on_hold"
  | "followup_later"
  | "lost";

export type ProjectType = "mvp" | "saas" | "ai" | "webapp" | "erp" | "other";
export type LeadSource = "cold_call" | "referral" | "website" | "linkedin" | "other";

export interface UserRow {
  id: string;
  email: string;
  full_name: string;
  role_id: string;
  role_name: string;
  avatar_url: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type CompanySegment = "sme" | "startup" | "enterprise";

export interface CompanyRow {
  id: string;
  name: string;
  industry: string | null;
  size: string | null;
  website: string | null;
  location: string | null;
  logo_url: string | null;
  linkedin_url: string | null;
  segment: CompanySegment | null;
  created_by: string | null;
  created_at: string;
  /** Monotonic row version, returned as an ETag and sent back via If-Match. */
  version: number;
  /** Set when soft-deleted; such rows are hidden from every query. */
  deleted_at?: string | null;
}

export interface ContactRow {
  id: string;
  company_id: string;
  full_name: string;
  role: string | null;
  email: string | null;
  phone: string | null;
  linkedin_url: string | null;
  avatar_url: string | null;
  source: LeadSource | null;
  is_primary: boolean;
  created_at: string;
  /** Monotonic row version, returned as an ETag and sent back via If-Match. */
  version: number;
  /** Set when soft-deleted; such rows are hidden from every query. */
  deleted_at?: string | null;
  /** Required before a voice agent may place an outbound AI call to this contact. */
  ai_call_consent: boolean;
  /** How they agreed. Nobody is called while this is missing. */
  ai_call_consent_source?: "web_form" | "written" | "verbal" | "contract" | "other" | null;
  ai_call_consent_note?: string | null;
  ai_call_consent_at?: string | null;
  /** When they asked an AI agent not to call again. */
  ai_call_opted_out_at?: string | null;
  /** Where they are, if their phone number does not say so. */
  timezone?: string | null;

  /**
   * Marketing attribution, exactly as the click carried it. Written only by the public
   * lead-capture endpoint; not settable through the authenticated contact endpoints, so
   * nobody can rewrite where a lead came from after the fact. Use `lib/attribution.ts` to
   * turn these into a channel label rather than reading utm_source directly -- the same Meta
   * click arrives as facebook / fb / ig / instagram depending on placement.
   */
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
  utm_term?: string | null;
  landing_page_url?: string | null;
  referrer_url?: string | null;
  captured_at?: string | null;
}

/**
 * A lead is a *qualification* record: who the prospect is, where they came from and when to
 * follow up. Pipeline stage and commercials belong to its opportunities -- a lead may have
 * several over time (the build, then the retainer). Use the helpers in `lib/leads.ts` to read
 * a lead's current pipeline position.
 */
export interface LeadRow {
  id: string;
  company_id: string;
  primary_contact_id: string | null;
  owner_id: string;
  project_type: ProjectType;
  lead_source: LeadSource;
  last_contact_date: string | null;
  next_followup_date: string | null;
  tags: string[];
  no_touch_alert?: boolean | null;
  created_at: string;
  updated_at: string;
  /** Monotonic row version, returned as an ETag and sent back via If-Match. */
  version: number;
  /** Set when soft-deleted; such rows are hidden from every query. */
  deleted_at?: string | null;
}

/** A lead's pursuit, as embedded in lead responses. */
export interface LeadOpportunityRow {
  id: string;
  title: string;
  stage: LeadStage;
  status: OpportunityStatus;
  quoted_value: number | null;
  currency: string;
  deal_probability: number;
  priority_score: number;
  updated_at: string;
}

/** A lead as returned by list and detail endpoints, with its pursuits embedded. */
export interface LeadWithOpportunities extends LeadRow {
  companies?: Partial<CompanyRow> | null;
  opportunities: LeadOpportunityRow[];
}

export interface LeadIntelligenceRow {
  id: string;
  lead_id: string;
  pain_points: string | null;
  tech_stack: string | null;
  budget_hints: string | null;
  decision_makers: string | null;
  competitors_involved: string | null;
  objections_raised: string | null;
  strategic_notes: string | null;
  comm_preference: string;
  updated_at: string;
  updated_by: string | null;
  /** Monotonic row version, returned as an ETag and sent back via If-Match. */
  version: number;
}

export type ActivityType =
  | "call"
  | "email"
  | "meeting"
  | "note"
  | "stage_change"
  | "proposal_sent"
  | "task_created"
  | "task_completed"
  | "document_uploaded";

export interface ActivityRow {
  id: string;
  lead_id: string;
  type: ActivityType;
  description: string;
  outcome: string | null;
  performed_by: string;
  performed_at: string;
  metadata: Record<string, unknown> | null;
}

export type TaskStatus = "pending" | "snoozed" | "completed" | "cancelled";

export interface TaskRow {
  id: string;
  lead_id: string;
  owner_id: string;
  title: string;
  notes: string | null;
  /** Absolute instant the follow-up falls due; render in the owner's timezone. */
  due_at: string;
  status: TaskStatus;
  outcome_note: string | null;
  snoozed_to: string | null;
  completed_at: string | null;
  created_at: string;
  version: number;
}

export type MeetingStatus = "scheduled" | "completed" | "cancelled" | "rescheduled";
export type MeetingOutcome =
  | "interested"
  | "needs_proposal"
  | "budget_issue"
  | "not_interested"
  | "followup_later";

export interface MeetingRow {
  id: string;
  lead_id: string | null;
  owner_id: string;
  title: string;
  google_event_id: string | null;
  google_meet_link: string | null;
  scheduled_at: string;
  duration_minutes: number;
  status: MeetingStatus;
  outcome: MeetingOutcome | null;
  outcome_notes: string | null;
  created_at: string;
  /** Monotonic row version, returned as an ETag and sent back via If-Match. */
  version: number;
}

export type OpportunityStatus = "active" | "won" | "lost" | "on_hold";

/** Canonical pipeline row per lead — Kanban stage + commercial fields + proposals FK target. */
export interface OpportunityRow {
  id: string;
  lead_id: string;
  owner_id: string;
  title: string;
  /** Pipeline position. Owned here; leads no longer carry a copy. */
  stage: LeadStage;
  quoted_value: number | null;
  currency: string;
  deal_probability: number;
  priority_score: number;
  tags: string[];
  timeline_weeks: number | null;
  tech_stack: string | null;
  requirements_doc: string | null;
  architecture_notes: string | null;
  status: OpportunityStatus;
  score_override: number | null;
  score_override_reason: string | null;
  created_at: string;
  updated_at: string;
  /** Monotonic row version, returned as an ETag and sent back via If-Match. */
  version: number;
  /** Set when soft-deleted; such rows are hidden from every query. */
  deleted_at?: string | null;
}

/** What the agents did on the phone, from `GET /voice-agents/calls/activity`. */
export interface CallActivity {
  days: number;
  total: number;
  /** In the same number of days before. */
  total_before: number;
  talk_seconds: number;
  by_day: { date: string; inbound: number; outbound: number }[];
  by_status: Partial<Record<CallStatus, number>>;
  /** Weekday 0 is Monday. */
  by_hour: { weekday: number; hour: number; calls: number; completed: number }[];
  by_agent: { voice_agent_id: string; calls: number; completed: number; talk_seconds: number }[];
  /** False when there were too many calls to look at. */
  complete: boolean;
  timezone: string;
}

/** Shape returned by `GET /opportunities/by-lead/{id}` — a light subset of {@link OpportunityRow}. */
export type OpportunitySummaryRow = Pick<
  OpportunityRow,
  | "id"
  | "lead_id"
  | "title"
  | "status"
  | "stage"
  | "quoted_value"
  | "currency"
  | "deal_probability"
  | "priority_score"
  | "updated_at"
>;

export type ProposalDocStatus = "draft" | "sent" | "under_review" | "accepted" | "rejected";

export interface ProposalRow {
  id: string;
  opportunity_id: string;
  /** Document version shown to users (v1, v2, ...). Not the concurrency counter. */
  version: number;
  /** Monotonic row version, returned as an ETag and sent back via If-Match. */
  row_version: number;
  title: string;
  file_url: string | null;
  figma_url: string | null;
  github_url: string | null;
  loom_url: string | null;
  quoted_price: number | null;
  change_notes: string | null;
  status: ProposalDocStatus;
  sent_at: string | null;
  created_by: string | null;
  created_at: string;
}

/** Score tier labels */
export function scoreTier(score: number): "Hot" | "Warm" | "Cold" {
  if (score >= 80) return "Hot";
  if (score >= 50) return "Warm";
  return "Cold";
}

/** Billing (mirrors apps/api/app/schemas/billing.py). */
export type PlanId = "starter" | "growth" | "scale";
export type PlanFeature = "ai" | "voice_agents";

export interface PlanInfo {
  id: PlanId;
  name: string;
  /** Everyone in the workspace costs this ... */
  price_per_seat_usd: number;
  /** ... and people with an AI seat cost this on top. */
  ai_seat_usd: number;
  features: PlanFeature[];
  description: string;
  /** False when the server has no Dodo product configured for this plan. */
  available: boolean;
}

export interface CallUsage {
  calls: number;
  minutes: number;
  cents: number;
  trial_minutes: number;
}

export interface CallBilling {
  cents_per_minute: number;
  trial_minutes: number;
  incoming: CallUsage;
  outgoing: CallUsage;
}

export interface BillingOverview {
  plan: "trial" | PlanId;
  /** "trialing", or the subscription's status at Dodo Payments. */
  status: string;
  /** What the organization can do right now; "read_only" refuses every write. */
  access: "trial" | "paid" | "read_only";
  features: PlanFeature[];
  trial_ends_at: string | null;
  trial_days_left: number;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  seats: number | null;
  seat_limit: number;
  seats_used: number;
  ai_seats: number | null;
  ai_seat_limit: number;
  ai_seats_used: number;
  /** Whether the person signed in may use AI. */
  has_ai_seat: boolean;
  /** This month's calls. Only for admins. */
  calls: CallBilling | null;
  has_subscription: boolean;
  can_manage: boolean;
  configured: boolean;
  plans: PlanInfo[];
}
