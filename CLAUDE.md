# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

CRM Lite: a multi-tenant deal-flow CRM for software services agencies (lead pipeline, opportunities, proposals, follow-ups, AI voice calling). Turborepo monorepo: `apps/web` (Next.js 15), `apps/api` (FastAPI), `apps/worker` (Celery), `apps/site` (the public website, Astro, static), `packages/types`, `packages/ui`, `packages/scoring`, `packages/billing`, `packages/ai`, backed by Supabase (Postgres + RLS + Auth + Storage). See `README.md` for the feature/tech overview, `SETUP.md` for full environment setup, and `tdd.md` for the complete design record (§23 is a changelog of everything shipped since the original v1.0 scope — read it before trusting anything else in that document, since several earlier sections are now stale and §23.5 lists which ones).

## Commands

```bash
# Local infrastructure (Qdrant, for the AI knowledge base). Supabase is separate.
docker compose up -d qdrant

# Everything, from repo root (requires apps/api/.venv and apps/worker/.venv to already exist)
pnpm install
pnpm dev              # turbo dev: web + api + worker together
pnpm build            # turbo build
pnpm lint             # turbo lint
pnpm test             # turbo test

# Frontend only
pnpm --filter web dev
pnpm --filter web build     # also type-checks and lints; treat a failure here as a real error
pnpm --filter web lint

# Backend (from apps/api, venv already created per SETUP.md)
.venv/Scripts/python -m pytest -q                                  # all tests
.venv/Scripts/python -m pytest tests/test_voice_agents.py -q       # one file
.venv/Scripts/python -m pytest tests/test_voice_agents.py::test_an_admin_can_create_a_voice_agent -q   # one test
.venv/Scripts/uvicorn app.main:app --reload --port 8000

# Worker (from apps/worker)
.venv/Scripts/python -m pytest -q
.venv\Scripts\celery -A worker_app worker --loglevel=info -P solo   # Windows: worker only
.venv\Scripts\celery -A worker_app beat --loglevel=info             # Windows: scheduler needs its own process
.venv/bin/celery -A worker_app worker -B --loglevel=info            # macOS/Linux: both together

# Shared AI package (installed into both venvs via -e; run its tests from either)
apps/api/.venv/Scripts/python -m pytest packages/ai/tests -q

# What the legal_safety migration promises, on a Postgres in memory (never on a real one)
npm install --no-save --prefix supabase/tests @electric-sql/pglite && node supabase/tests/legal_safety.mjs

# Public website (from repo root). `check` reads dist/, so build first; it also fails when the
# prices on the site differ from packages/billing.
pnpm --filter site build && pnpm --filter site check

# Database migrations
supabase db push --dry-run    # review before applying
supabase db push              # migrations are forward-only: fix a mistake with a new one, never by editing an applied file
```

The API test suite (`apps/api/tests/test_api_contract.py`) enforces its own conventions in CI — every route versioned under `/api/v1`, every operation with a summary/response schema/security requirement — so a new endpoint that skips one of those fails the suite, not just a lint pass.

## Architecture

### Authorization is layered, and RLS is the real authority

Postgres row-level security decides what a query can see; the API's dependencies (`AdminDep`, `require_permission(...)` in `apps/api/app/api/deps.py`) are an *additional* application-layer gate on top, not a replacement. When adding a mutating endpoint on an existing table, check that a corresponding RLS policy exists for that operation — a missing one fails silently (PostgREST returns zero rows affected, no error), not loudly. This has happened twice in this codebase already (`organizations` and `phone_numbers` were both missing their `UPDATE` policy after being added).

`is_admin(uid)` is the single chokepoint nearly every RLS policy calls rather than inlining a role check — this is what made converting the fixed role enum to the dynamic `roles` table (below) a mostly mechanical change. The one function that had an inlined check instead (`can_access_lead()`) broke silently when that migration landed and caused a real outage; if a permission/role change ever seems to have no effect somewhere, check for an inlined check that bypassed the chokepoint.

### Multi-tenancy

Every tenant-owned table carries `organization_id`, populated by a `BEFORE INSERT` trigger (`set_parent_organization()` in `supabase/migrations/20260905140000_initial_schema.sql`, or a bespoke per-table version where the generic shape doesn't fit — see `set_meeting_organization()`, `set_role_organization()`, `set_call_organization()`). Never accept `organization_id` from a request body; it is always derived server-side. The one legitimate exception is a service-role write where the org id has already been resolved from a trusted, signature-verified lookup (see the voice-webhook pattern below) — even there, the trigger only trusts the value when `auth.uid()` is absent (a real user session always overrides it with the derived value).

### Dynamic RBAC

Roles are organization-owned data (`roles`, `role_permissions`, `permissions` tables — `supabase/migrations/20260905160000_dynamic_roles.sql`), not a fixed enum. `roles.grants_full_access` is the "sees everything in the org" flag; permissions are feature gates on top (which actions/screens a role can use), not a row-visibility mechanism — row visibility is still "own your records, or hold a full-access role." An admin can create/edit/delete roles and their permission grants from the "User management" (`/agents`) screen. `require_permission("<resource>.<action>")` in `deps.py` is how an endpoint checks a specific granted permission; `AdminDep` checks `grants_full_access` specifically. New organizations get the four seeded default roles (Admin/Agent/SDR/Partner) via `seed_default_roles()`, called from `handle_new_user()`.

### Voice agents: the trust boundary that matters most

`apps/api/app/api/v1/endpoints/voice_webhooks.py` receives callbacks from an external voice-calling platform (Vapi), not a logged-in user — there is no JWT, so it is authenticated by a shared secret instead (`verify_platform_secret` in `app/core/webhook_security.py`) and deliberately declares none of the usual auth dependencies. Vapi has no body-signing scheme: it echoes a static secret in a header we set on the assistant's `server.headers`, so there is nothing to verify the payload against. (Dodo, by contrast, does sign its bodies — `verify_standard_webhook` in the same module. Do not assume the two work alike.) Because a static secret does not bind to the payload, a captured request is replayable; what bounds the damage is that every handler re-resolves the call and the organization from our own database rather than trusting the body. The payload's own claims (including anything that looks like an organization or user id) are never trusted directly; `organization_id` is always resolved server-side from the platform's `call_id` via a lookup into the `calls` table that this API itself created at dial time. Every mid-call tool in `app/services/voice_tools.py` receives that resolved org id as a parameter and must scope its own queries by it — an LLM's tool-call arguments are attacker/hallucination-controllable in the same way a browser's request body is, and should be treated with the same suspicion.

Outbound calling has two independent gates before a call is placed: a per-contact `ai_call_consent` flag (`contacts` table) and a one-time per-organization compliance acknowledgment (`organizations.ai_calling_compliance_ack_at`). A blocked attempt is still logged (`calls.status = 'no_consent_blocked'`), not silently dropped.

**An agent's behaviour is compiled, never client-written.** `voice_agents.script` (structured JSONB: goal, opening, talking points, questions, objections, must/never, closing, tone) is the source of truth; `system_prompt` is the output of `dracara_ai.voice_script.compile_prompt()` and is not writable through the API. `HARD_RULES` is emitted *after* the client's own words and introduced as overriding them, which is what stops a creative script removing "say you are an AI if asked" or "never quote a price you cannot look up". The "what you can do" section is generated from the same enabled-tool set that is declared to the platform, so the prompt can never offer a tool the agent does not have. Add a new goal/tone/tool/lead field in `voice_script.py` only — the API's schemas build their `Literal`s from those dicts, and the UI's labels key off them.

**`voice_agents.data_access` is enforced in the dispatcher, not in the tool declarations.** `voice_tools.dispatch()` reads the policy from the agent row that the *resolved call row* points at (never from the payload, same rule as `organization_id`) and refuses a disabled tool before it does any work. Filtering `TOOL_DEFINITIONS` in `voice_platform` is usability, not security: a tool call can arrive for a tool that was never declared. `get_lead_context` is additionally filtered field-by-field against `data_access.lead_fields`, and reads only the tables a chosen field needs. `ALWAYS_ON_TOOLS` (`check_consent`, `log_call_outcome`) are deliberately not an organization's choice — an agent that cannot check consent would call people who refused.

**Who may do what with an agent** is decided in the database (`can_see_agent()`, `can_control_agent()`, `guard_agent_settings()` in `20261226000000_ai_seats_and_calls.sql`): admins, and the people in `voice_agent_controllers`, who also need an AI seat to change or call. Prices, limits, phone number and handoff number are for admins. The endpoints repeat it only to give a reason instead of a 404.

**Every call goes through `app/services/phone.py`**, which runs as the service role: `place()`, `answer()` (the platform's `assistant-request` for an incoming call), `finish()`, the queue and `catch_up()`. Start a call only with the `open_call` database function (limits and the row in one step) and end it only with `finish()` (`close_call`: once, with its minutes on the bill). Tool arguments never decide whose data is used: the webhook puts in `call_id`, `lead_id` and `contact_id` itself.

**Prices are decided by `app/services/negotiation.py`, not by the model.** The lowest price must never get into a prompt, a tool result or `script_snapshot`; `tests/test_negotiation.py` checks that.

### Deleting is real, and new functions are public by default

`20261225000000_legal_safety.sql` holds terms, consent, account and workspace deletion, and retention. Three rules follow from it. A new table with an `organization_id` must be added to `purge_organization()`, or go away with a row that is (`ON DELETE CASCADE`), and one that names a person to `forget_user()`; `supabase/tests/legal_safety.mjs` fails if a deleted workspace leaves rows behind. Whatever lives outside Postgres (files, vectors, recordings) is noted in `erasures` in the same transaction and deleted by `apps/worker/privacy_jobs.py`. And the default privileges grant EXECUTE on every new function to `anon` and `authenticated`: a `SECURITY DEFINER` function that changes data needs its own `REVOKE`.

The texts in `apps/api/app/legal_texts` make promises about what the code does. When a feature sends data somewhere new or keeps it longer, change them in the same commit, add the company to `helpers()` in `app/services/legal.py`, and raise `LEGAL_VERSION`'s default.

### FastAPI route registration order matters

A single-segment wildcard route (`/{resource_id}`) registered before a literal-path route (`/resource/special-path`) will swallow it — FastAPI matches in declaration order. Literal sibling paths (`/phone-numbers`, `/calls`) must be declared before the `/{id}` CRUD routes in the same router file; this has already caused one real bug in `voice_agents.py`.

### AI: one shared package, pure graphs, and a vector store with no RLS

Every model call in the product lives in `packages/ai` (`dracara_ai`), installed from the workspace into both `apps/api` and `apps/worker` — same reasoning as `packages/scoring`: a prompt that exists in two copies drifts silently. LangGraph is the orchestration primitive; OpenAI is the provider; prompts all live in `prompts.py`.

**Graphs are pure.** A graph takes plain data in and returns a Pydantic model out — no database handle, no `organization_id`, no writes. Tenant scoping and all DB I/O stay in the caller (an API service, or a worker task in `apps/worker/ai_jobs.py`). The one exception, `graphs/assistant.py`, still holds no DB client: it receives already-bound reader callables as tools.

**`vector_store.py` is the one place in this codebase where a forgotten tenant filter fails *open*.** Postgres RLS is a backstop everywhere else; Qdrant has none, so a missing filter returns results — just another organization's. `organization_id` is therefore a required keyword-only argument on every read and delete there, applied inside the module rather than by callers, and there is deliberately no unfiltered variant. Do not add one. `search_knowledge_base` in `voice_tools.py` takes the agent id from the resolved `calls` row, never from the model's tool-call arguments — the same trust boundary as every other voice tool.

The assistant's tools (`app/services/ai/assistant_tools.py`) bind to the **caller's RLS-scoped `DbDep` client, never `AdminDbDep`**. That is the entire security argument for the feature: the model cannot read a row the user could not already open, and there is no org id in that module to get wrong. Swapping in the admin client would silently undo it.

**AI apps from outside come in through `/mcp` only** (`app/api/mcp.py`). Supabase signs them in, and their token names the app in `client_id`; `get_current_user` refuses such a token everywhere else. A tool is a line in `app/services/mcp_tools.py` that points at an endpoint, called in-process as that person, so a new one needs no checks of its own. Never add one that deletes, calls, invites or spends.

`ai_usage` attributes every call to an organization and `AI_MONTHLY_TOKEN_BUDGET` caps it — one API key serves every tenant.

**Web research (`search.py`, `graphs/research.py`) is where the product meets the open web.** Outbound, only a company's name and domain may reach Exa — `company_queries()` takes exactly those two strings so there is no channel for CRM content; never add one. Inbound, page text is untrusted: the research graph has no tools and writes nothing, `verify_citations()` drops any claim whose citation is not a source actually retrieved, and enums/URLs are validated in code. Research returns *suggestions*; applying one is an ordinary `PATCH /companies/{id}` with `If-Match`. The API reads the company or lead through `DbDep` *before* searching, so an invisible record is a 404 and its name never leaves the product.

slowapi's `@limiter.limit` on a route that returns a model (not a `Response`) needs a `response: Response` parameter, or every *successful* call raises after the work is done. This bit `draft_proposal` once.

### Worker: service-role, tenant-scoping is manual

`apps/worker` has no per-request user token — it always acts with the service role and is responsible for its own tenant scoping. Most scheduled jobs (`apps/worker/worker_app.py`) scan across every organization in one query and rely on the row's own `organization_id`/`owner_id` to route the resulting notification correctly, rather than filtering the query itself (`overdue_escalation` groups admins by `organization_id` in Python after fetching them, for example). `packages/scoring` exists specifically so the API and the worker never run two independent copies of the opportunity-scoring formula that can silently drift — both install it from the workspace rather than vendoring their own copy.

### Frontend: the drawer pattern

Every create/edit form is a slide-in panel built on `EntityDrawer` (`apps/web/components/shared/entity-drawer.tsx`), not a separate page or a modal. All backend calls go through `apps/web/lib/api.ts` (`apiFetch`/`apiList`/`apiPage`/`apiListAll`) rather than a raw `fetch` — this is where the Supabase access token gets attached and where `ApiError` (carrying the backend's RFC 9457 Problem Details fields) gets thrown. See `apps/web/README.md` for the full convention.

### Billing is a commercial gate, not a security boundary

AI is billed for the people who hold an AI seat (`users.has_ai_seat`, never more than `ai_seats`, kept by the trigger `guard_ai_seat()`), so a router with AI needs `plan_gate(FEATURE_AI, ai_seat=True)`. Calls are billed by the minute from `call_usage`. Plans and `entitlements()` live in `packages/billing` (shared by the API and worker, same reasoning as `packages/scoring`). Subscription state is `organization_subscriptions`, which has a member SELECT policy and **no write policies** — only the service role (the Dodo webhook, checkout) writes it; never move plan/status onto a table an admin can update. Writes on the CRM routers go through `plan_gate()` (attached per router in `app/api/v1/router.py`); reads are never gated. A missing subscription row fails open, deliberately. The Dodo webhook resolves the organization from the customer id the API stored, never from payload metadata.

### Testing patterns worth reusing

`apps/api/tests/conftest.py`'s `FakeDb` fakes the PostgREST client by keying responses on `"{METHOD} {table}"} (ignoring query params), and `authed_client` overrides both `get_db` and `get_admin_db` with the same fake instance. Because `FakeDb` ignores query params, a filter on a dropped or moved column passes every unit test and fails only against Postgres (this shipped twice: `users.role`, `leads.stage`). `tests/test_schema_drift.py` checks every literal PostgREST filter in the API and worker against the columns the migrations define — if it flags something, the query is wrong, not the test. For mocking an outbound HTTP call (an external API, not Supabase), monkeypatch the relevant module's `get_http_client` to a small fake object recording calls — see `tests/test_auth_endpoints.py` or `tests/test_voice_platform.py` for the pattern.
