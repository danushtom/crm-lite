// Plays the part of crm-lite's API and of Supabase's sign-in, with made-up data kept in memory, so
// that the clips can be filmed without a database, without AI and without anybody's real clients.
// DELAY makes every answer slower (ms), FAIL=/path makes that address fail.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

const DELAY = Number(process.env.DELAY ?? 250);
let fail = process.env.FAIL ?? "";
let delay = DELAY;
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const day = 86_400_000;
const now = Date.now();
const iso = (days, hour) => { const d = new Date(now + days * day); if (hour !== undefined) d.setHours(hour, 0, 0, 0); return d.toISOString(); };
const pick = (list, n) => list[n % list.length];
const me = { id: id(1), email: "asha@example.com", full_name: "Asha Verma" };

const industries = ["Logistics", "Healthcare", "Fintech", "Retail", "Education", "Manufacturing"];
const companyNames = ["Northwind Freight", "Bluebird Clinics", "Kite Payments", "Marigold Stores", "Openfield Schools", "Harbor Steelworks", "Lumen Analytics", "Cedar Insurance", "Palmtree Travel", "Orbit Robotics", "Saffron Foods", "Quartz Legal", "Willow Homes", "Tidal Energy"];
const people = ["Ravi Menon", "Elena Rossi", "Tom Becker", "Priya Nair", "Yuki Tanaka", "Sofia Alvarez", "Omar Haddad", "Grace Kim", "Liam Walsh", "Nina Petrov", "Arjun Rao", "Chloe Martin", "Ben Carter", "Fatima Zahra", "Hugo Silva", "Mei Lin", "David Osei", "Anna Novak"];
const stages = ["prospect", "contacting", "discovery_scheduled", "requirements_gathering", "solution_design", "proposal_sent", "negotiation", "won", "delivery_transition", "on_hold", "followup_later", "lost"];
const statusOf = (stage) => (["won", "delivery_transition"].includes(stage) ? "won" : stage === "lost" ? "lost" : stage === "on_hold" ? "on_hold" : "active");
const types = ["mvp", "saas", "ai", "webapp", "erp", "other"];
const sources = ["cold_call", "referral", "website", "linkedin", "other"];

const companies = companyNames.map((name, i) => ({ id: id(100 + i), name, industry: pick(industries, i), size: pick(["11-50", "51-200", "201-500"], i), website: `https://${name.toLowerCase().replace(/ /g, "")}.example`, location: pick(["Rotterdam, Netherlands", "Berlin, Germany", "Austin, USA", null], i), logo_url: null, linkedin_url: i % 3 ? null : "https://linkedin.com/company/example", segment: pick(["sme", "startup", "enterprise"], i), created_by: me.id, created_at: iso(-60 + i), version: 1, deleted_at: null }));
const contacts = Array.from({ length: 34 }, (_, i) => ({ id: id(200 + i), company_id: companies[i % companies.length].id, full_name: `${people[i % people.length]}${i >= people.length ? "" : ""}`, role: pick(["CTO", "Head of Product", "Founder", "Operations lead", null], i), email: i % 7 === 6 ? null : `${people[i % people.length].split(" ")[0].toLowerCase()}${i}@example.com`, phone: i % 5 ? "+91 98450 00000" : null, linkedin_url: null, avatar_url: null, source: pick([...sources, null], i), is_primary: i < companies.length, created_at: iso(-50 + i), version: 1, deleted_at: null, ai_call_consent: i % 2 === 0, ai_call_consent_source: i % 4 === 0 ? "written" : null, ai_call_consent_note: i % 4 === 0 ? "Email of 3 December" : null, ai_call_consent_at: i % 2 === 0 ? iso(-20) : null, ai_call_opted_out_at: i % 6 === 1 ? iso(-5) : null, timezone: null, utm_source: pick(["facebook", null, "google", "ig", null], i), utm_medium: pick(["paid", null, "cpc", "paid", null], i), utm_campaign: pick(["spring", null, "brand", "spring", null], i) }));
const opportunities = [];
const leads = Array.from({ length: 28 }, (_, i) => ({ id: id(300 + i), company_id: companies[i % companies.length].id, primary_contact_id: contacts[i % contacts.length].id, owner_id: me.id, project_type: pick(types, i), lead_source: pick(sources, i), last_contact_date: iso(-i), next_followup_date: i % 3 ? iso(i % 9 - 2).slice(0, 10) : null, tags: pick([["priority"], [], ["renewal", "ai"], ["inbound"]], i), created_at: iso(i < 18 ? -i : -(26 + i - 18)), updated_at: iso(-i / 3), version: 1, deleted_at: null }));
leads.forEach((lead, i) => { if (i % 9 === 8) return; const stage = pick(stages, i); opportunities.push({ id: id(400 + i), lead_id: lead.id, owner_id: me.id, title: `${companies[i % companies.length].name} ${pick(["platform", "portal", "assistant", "app"], i)}`, stage, quoted_value: 18_000 + ((i * 7_300) % 96_000), currency: "USD", deal_probability: (i * 17) % 95 + 5, priority_score: (i * 23) % 100, tags: lead.tags, timeline_weeks: 8 + i % 10, tech_stack: "Next.js, Postgres", requirements_doc: "Booking flow, payments and an admin area.", architecture_notes: null, status: statusOf(stage), score_override: null, score_override_reason: null, created_at: lead.created_at, updated_at: lead.updated_at, version: 1, deleted_at: null }); });
// Older business, so that the charts have a year behind them. It comes after the rows the films use.
Array.from({ length: 46 }, (_, i) => {
  const opened = -(24 + i * 7.3), closed = Math.min(-2 - (i % 5) * 9, opened + 12 + (i % 4) * 9), stage = i % 12 === 5 ? "negotiation" : i % 12 === 9 ? "proposal_sent" : i % 3 === 1 ? "lost" : "won";
  const at = { created_at: iso(opened), updated_at: iso(closed < opened ? opened + 1 : closed) };
  const lead = { ...leads[i % 28], ...at, id: id(2300 + i), company_id: companies[(i * 5) % companies.length].id, lead_source: pick(["website", "referral", "website", "linkedin", "cold_call", "website", "referral"], i), last_contact_date: at.updated_at, next_followup_date: null };
  leads.push(lead);
  opportunities.push({ ...opportunities[i % 20], ...at, id: id(2400 + i), lead_id: lead.id, title: `${companies[(i * 5) % companies.length].name} ${pick(["portal", "app", "platform"], i)}`, stage, status: statusOf(stage), quoted_value: 14_000 + ((i * 9_700) % 78_000), priority_score: (i * 31) % 100 });
});
opportunities.forEach((o, i) => { o.owner_id = pick([me.id, id(2), id(3), me.id, id(2)], i); });
const tasks = Array.from({ length: 11 }, (_, i) => ({ id: id(500 + i), lead_id: leads[i].id, owner_id: me.id, title: pick(["Send the revised quote", "Call about the timeline", "Share the case study", "Book a demo", "Check the contract"], i), notes: i % 2 ? "They asked for this in the last meeting." : null, due_at: iso(pick([-3, -1, 0, 0, 2, 4, 7, 9, 12, -5, 1], i), 9 + i % 8), status: "pending", outcome_note: null, snoozed_to: null, completed_at: null, created_at: iso(-9), version: 1 }));
const meetings = Array.from({ length: 24 }, (_, i) => ({ id: id(600 + i), lead_id: leads[i].id, owner_id: me.id, title: pick(["Discovery call", "Demo", "Quarterly review", "Contract talk"], i), google_event_id: null, google_meet_link: i % 2 ? "https://meet.example/abc" : null, scheduled_at: iso(-20 + i * 2, 10 + i % 7), duration_minutes: pick([30, 45, 60], i), status: i < 10 ? "completed" : "scheduled", outcome: i < 10 ? "interested" : null, outcome_notes: null, created_at: iso(-30), version: 1 }));
const activities = Array.from({ length: 40 }, (_, i) => ({ id: id(700 + i), lead_id: leads[i % 8].id, type: pick(["call", "email", "note", "meeting", "stage_change"], i), description: pick(["Talked about scope and budget", "Sent the proposal summary", "They prefer a phased rollout", "Met the whole team", "Moved to discovery"], i), outcome: i % 3 ? null : "Positive", performed_by: me.id, performed_at: iso(-i / 2), metadata: null }));
const proposals = opportunities.slice(0, 6).map((o, i) => ({ id: id(800 + i), opportunity_id: o.id, version: 1, row_version: 1, title: `Proposal for ${o.title}`, file_url: null, figma_url: i % 2 ? "https://figma.com/x" : null, github_url: null, loom_url: null, quoted_price: o.quoted_value, change_notes: "First draft", status: pick(["draft", "sent", "accepted"], i), sent_at: null, created_by: me.id, created_at: iso(-6) }));
const notifications = Array.from({ length: 9 }, (_, i) => ({ id: id(900 + i), type: "task", title: pick(["Follow-up due today", "Deal is stalling", "New lead assigned to you"], i), body: pick(["Call Northwind Freight about the timeline", "No activity in ten days", null], i), read_at: i < 4 ? null : iso(-2), created_at: iso(-i / 4) }));
const roles = [["Admin", true], ["Agent", false], ["SDR", false], ["Partner", false]].map(([name, full], i) => ({ id: id(20 + i), name, grants_full_access: full, is_system: i === 0, permissions: full ? [] : ["leads.read", "leads.write"], user_count: i + 1, version: 1 }));
const agents = people.slice(0, 5).map((full_name, i) => ({ id: i ? id(1 + i) : me.id, email: i ? `${full_name.split(" ")[0].toLowerCase()}@example.com` : me.email, full_name: i ? full_name : me.full_name, role_id: roles[i % 4].id, has_ai_seat: i < 3, role_name: roles[i % 4].name, avatar_url: null, is_active: i !== 4, created_at: iso(-80), updated_at: iso(-3), version: 1, open_leads: 4 + i, timezone: "Asia/Kolkata" }));
const script = { goal: "qualify", tone: "warm", opening: "Hi, this is Maya, an AI assistant calling for Verma Studio.", talking_points: ["We build web and mobile products for growing companies", "Most projects start with a two-week discovery"], questions: [{ ask: "What should the new software do for you?", why: "Fit", required: true }, { ask: "When would you like to go live?", why: "Timing", required: true }, { ask: "Who else decides on this?", why: "Decision makers", required: false }], objections: [], must: ["Be brief"], never: ["Promise a date"], closing: "Thanks for your time.", handoff: "", extra: "", max_minutes: 8 };
const access = { tools: { get_lead_context: true, check_consent: true, book_appointment: true, log_call_outcome: true }, lead_fields: ["company_name", "stage"] };
const prices = { enabled: true, currency: "USD", items: [{ name: "Discovery sprint", list_price: "4000", lowest_price: "3400", includes: "Two weeks, a clickable prototype and a fixed price for the build" }, { name: "Web app", list_price: "18000", lowest_price: "15000", includes: "Design, build and three months of support" }], quote_discount_percent: 10, may_give: ["Two more weeks of support", "Payment in three parts"], may_ask: ["Half of it up front", "A decision this week"] };
const controller = (a) => ({ id: a.id, full_name: a.full_name, avatar_url: a.avatar_url ?? null, has_ai_seat: Boolean(a.has_ai_seat) });
const voice = ["Inbound receptionist", "Outbound qualifier", "Win-back caller"].map((name, i) => ({ id: id(40 + i), name, persona_name: pick(["Maya", "Leo", "Iris"], i), role_title: pick(["Receptionist", "Sales development", "Account care"], i), avatar_key: pick(["aurora", "cobalt", "ember"], i), script, data_access: access, system_prompt: "You are an AI assistant who calls for Verma Studio, a software studio. Say so in your first sentence, and that the call may be recorded. Find out whether there is a real project behind the enquiry. Ask one question at a time. Never name a price that is not in the documents. If the person does not want to be called again, thank them, note it, and end the call.", direction: pick(["inbound", "outbound", "both"], i), voice_id: null, platform: "vapi", platform_assistant_id: "a", phone_number_id: i ? null : id(60), disclosure_script: "This call may be recorded.", is_active: i !== 2, version: 1, negotiation: i ? {} : prices, monthly_call_limit: i ? null : 400, handoff_number: i ? null : "+919845000001", controllers: agents.slice(1, 3 - i).map(controller), can_control: true }));
const calls = Array.from({ length: 14 }, (_, i) => ({ id: id(1000 + i), voice_agent_id: voice[i % 3].id, contact_id: contacts[i].id, lead_id: leads[i].id, direction: i % 2 ? "outbound" : "inbound", status: pick(["completed", "completed", "completed", "completed", "in_progress"], i), to_number: "+91 98450 00000", from_number: "+91 80000 00000", started_at: iso(-i / 5), ended_at: iso(-i / 5), duration_seconds: 60 + i * 17, outcome: pick(["Meeting booked", "Wants a proposal", "Call back next week"], i), created_at: iso(-i / 5), recording_url: null, transcript: "Maya: Verma Studio, this is Maya, the AI assistant. This call may be recorded. How can I help?\n\nRavi: We need a booking system for two depots. Do you build that sort of thing?\n\nMaya: We do. When would you like it to go live, and who else decides on it?\n\nRavi: By spring. Just me and our CFO.\n\nMaya: Then let's get you both on a call with Asha. Thursday at ten?\n\nRavi: Perfect.", summary: "Northwind Freight needs a booking system for two depots, live by spring. Ravi decides together with the CFO. A call with Asha is booked for Thursday at 10:00.", suggested_next_action: "Send Ravi and the CFO the case study before Thursday", offers: i ? [] : [["15000", "17000", null, "countered"], ["16200", "16200", "Half of it up front", "countered"], ["16200", "16200", "Half of it up front", "agreed"]].map(([their_offer, our_offer, in_return, result]) => ({ item: "Web app", currency: "USD", list_price: "18000", their_offer, our_offer, in_return, result })) }));
// The rest of the month. Office hours are busier than evenings, and weekends are quiet.
Array.from({ length: 190 }, (_, i) => {
  const at = new Date(now - (3 + (i * 26.7) / 190) * day); at.setHours(pick([9, 10, 11, 14, 15, 16, 10, 12, 17, 19, 11, 15], i * 7 + (i % 5)), (i * 13) % 60, 0, 0);
  if ((at.getDay() === 0 || at.getDay() === 6) && i % 4) return;
  const status = pick(["completed", "completed", "completed", "failed", "completed", "completed", "no_consent_blocked", "completed", "completed"], i * 5);
  calls.push({ ...calls[i % 14], id: id(3000 + i), voice_agent_id: voice[pick([1, 1, 0, 2, 1, 0], i)].id, direction: i % 3 === 2 ? "inbound" : "outbound", status, duration_seconds: status === "completed" ? 70 + ((i * 37) % 320) : 0, outcome: status === "completed" ? pick(["Meeting booked", "Wants a proposal", "Not now", "Call back next week"], i) : null, started_at: at.toISOString(), ended_at: at.toISOString(), created_at: at.toISOString() });
});
const localDay = (when) => { const d = new Date(when); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const since = (days) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - days + 1); return d; };
function activity(days) {
  const seen = calls.filter((c) => new Date(c.created_at) >= since(days)), hours = new Map(), by = {};
  for (const c of seen) {
    const at = new Date(c.created_at), weekday = (at.getDay() + 6) % 7, key = `${weekday}-${at.getHours()}`;
    const slot = hours.get(key) ?? { weekday, hour: at.getHours(), calls: 0, completed: 0 };
    slot.calls += 1; slot.completed += Number(c.status === "completed"); hours.set(key, slot); by[c.status] = (by[c.status] ?? 0) + 1;
  }
  const talk = (list) => list.reduce((sum, c) => sum + (c.duration_seconds ?? 0), 0);
  return { days, total: seen.length, total_before: 104, talk_seconds: talk(seen), by_status: by, by_hour: [...hours.values()], complete: true, timezone: "Asia/Kolkata",
    by_day: Array.from({ length: days }, (_, i) => { const d = since(days); d.setDate(d.getDate() + i); const list = seen.filter((c) => localDay(c.created_at) === localDay(d)); return { date: localDay(d), inbound: list.filter((c) => c.direction === "inbound").length, outbound: list.filter((c) => c.direction === "outbound").length }; }),
    by_agent: voice.map((v) => { const list = seen.filter((c) => c.voice_agent_id === v.id); return { voice_agent_id: v.id, calls: list.length, completed: list.filter((c) => c.status === "completed").length, talk_seconds: talk(list) }; }).sort((x, y) => y.calls - x.calls) };
}
const queue = contacts.slice(3, 9).map((c, i) => ({ id: id(1400 + i), contact_id: c.id, contact_name: c.full_name, lead_id: null, reason: i ? "list" : "form", note: i ? "Is the project from spring on again?" : null, status: pick(["waiting", "waiting", "waiting", "done", "skipped", "waiting"], i), due_at: iso(0.1 * i), attempts: i % 3, detail: pick([null, null, "No answer", null, "No answer, after 3 tries", "Waiting for a good hour where they are"], i), call_id: null, created_at: iso(-1) }));

const db = { companies, contacts, leads, opportunities, tasks, meetings, notifications };
const company = (cid) => companies.find((c) => c.id === cid);
const fullLead = (l) => l && { ...l, companies: company(l.company_id) ?? null, opportunities: opportunities.filter((o) => o.lead_id === l.id && !o.deleted_at) };
const fullOpportunity = (o) => o && { ...o, leads: fullLead(leads.find((l) => l.id === o.lead_id)), proposals: proposals.filter((p) => p.opportunity_id === o.id), awaiting_answer: proposals.some((p) => p.opportunity_id === o.id && ["sent", "under_review"].includes(p.status)) };
const fullContact = (c) => c && { ...c, companies: company(c.company_id) ?? null };
const shape = { leads: fullLead, opportunities: fullOpportunity, contacts: fullContact };

class Problem { constructor(status, detail, code = "error") { Object.assign(this, { status, detail, code }); } }
const page = (list, url) => { const limit = Number(url.searchParams.get("limit") ?? 50), offset = Number(url.searchParams.get("offset") ?? 0); return { items: list.slice(offset, offset + limit), page: { limit, offset, total: list.length, has_more: offset + limit < list.length } }; };
const find = (list, rid, what) => { const row = list.find((r) => r.id === rid && !r.deleted_at); if (!row) throw new Problem(404, `${what} not found`, "not_found"); return row; };

function dashboard() {
  const open = opportunities.filter((o) => o.status === "active" && !o.deleted_at);
  const by = {}; const stage = {};
  for (const o of open) by[o.currency] = (by[o.currency] ?? 0) + o.quoted_value;
  for (const o of opportunities) stage[o.stage] = (stage[o.stage] ?? 0) + o.quoted_value;
  const total = open.reduce((s, o) => s + o.quoted_value, 0);
  return { pipeline_total: total, weighted_forecast: open.reduce((s, o) => s + (o.quoted_value * o.deal_probability) / 100, 0), stage_values: stage, pipeline_by_currency: by, mixed_currency: Object.keys(by).length > 1, followups_today_count: 2, overdue_tasks_count: 3, proposals_pending_response: 2, hot_leads_needing_action: leads.slice(3, 6).map((l) => l.id), win_loss_ratio_30d: { wins: 5, losses: 2 } };
}
const trend = (n) => Array.from({ length: n }, (_, i) => {
  const d = new Date(); d.setUTCDate(15); d.setUTCMonth(d.getUTCMonth() - (n - 1 - i)); const month = d.toISOString().slice(0, 7);
  const won = opportunities.filter((o) => o.stage === "won" && o.updated_at.startsWith(month)), opened = opportunities.filter((o) => o.created_at.startsWith(month)), sum = (list) => list.reduce((all, o) => all + (o.quoted_value ?? 0), 0);
  return { month, label: d.toLocaleString("en", { month: "short" }), won_value: sum(won), won_count: won.length, opened_value: sum(opened), opened_count: opened.length };
});

function change(list, rid, body, req, what) {
  const row = find(list, rid, what);
  const match = req.headers["if-match"]?.replace(/"/g, "");
  if (match && match !== "*" && !/^\d+$/.test(match)) throw new Problem(400, "If-Match must be a version number.", "bad_request");
  if (body.quoted_value !== undefined && body.quoted_value !== null && typeof body.quoted_value !== "number") throw new Problem(422, "quoted_value: not a number", "validation_error");
  for (const key of ["name", "full_name", "title", "stage", "status"]) if (body[key] === "") throw new Problem(422, key + ": must not be empty", "validation_error");
  if (match && match !== "*" && Number(match) !== (row.row_version ?? row.version)) throw new Problem(412, `${what} was changed by someone else since you opened it.`, "precondition_failed");
  if (body.email === "") throw new Problem(422, "value is not a valid email address", "validation_error");
  Object.assign(row, body, { updated_at: new Date().toISOString() }, row.row_version ? { row_version: row.row_version + 1 } : { version: row.version + 1 });
  if (body.stage) row.status = statusOf(body.stage);
  if (body.status === "completed") row.completed_at = new Date().toISOString();
  return row;
}

const intelligence = new Map();
const intel = (lead) => { if (!intelligence.has(lead)) intelligence.set(lead, { id: "intel-" + lead, lead_id: lead, pain_points: "Manual spreadsheets", tech_stack: "Excel", budget_hints: "$40,000 to $60,000", decision_makers: "CTO, CFO", competitors_involved: null, objections_raised: "Price", strategic_notes: "Wants a phased rollout.", comm_preference: "email", updated_at: iso(-1), updated_by: me.id, version: 1 }); return intelligence.get(lead); };

// What the AI would say. Written by hand, to fit the made-up data.
const ANSWER = "Two deals have gone quiet:\n\n• Marigold Stores app, $39,900. No reply in 12 days, and the budget isn't confirmed.\n• Openfield Schools platform, $47,200. No reply in 12 days.\n\nI would start with Marigold: offer a short call to settle the budget.";
const BRIEF = {
  brief: {
    summary: "Northwind Freight moves containers between Rotterdam and the Ruhr. About 40 people, and orders still run through spreadsheets.",
    why_now: "They opened a second depot in October, and two people type orders all day.",
    talking_points: ["One place for orders from both depots", "A first version within their budget of $40,000 to $60,000"],
    questions_to_ask: ["What goes wrong with an order today?", "Who besides Ravi decides?"],
    risks: [],
  },
  created_at: new Date().toISOString(),
};
const DRAFT = "What you told us\n\nTwo people type orders from emails into spreadsheets, all day. Since the second depot opened, orders get lost between the two.\n\nWhat we would build first\n\n1. One list of orders for both depots\n2. Orders read from incoming emails, checked by a person\n3. A page where customers see where their container is\n\nTime and price\n\nEight weeks, in two parts of four. The first part is useful on its own.\n[CONFIRM: price of the first part, within $40,000 to $60,000]\n\nNext step\n\nA call of thirty minutes with Ravi, to go through the list of orders together.";
const briefs = {};
const b2 = (path) => path.split("/")[3];

const legalTexts = { published: false, signup_open: true, version: "2026-12-25" };
const formKeys = [{ id: id(1500), name: "Website form", key: "lck_example", is_active: true, owner_id: null, call_back_agent_id: voice[1].id, created_at: iso(-40), last_used_at: iso(-1) }];
const state = { agreed: true, changed: false, brief: true, rules: { hours_start: 9, hours_end: 20, retention_days: null, calls_in_limit: 300, calls_out_limit: null }, departure: { alone: false, last_admin: false, heir_name: "Ravi Nair" }, legal: true, log: [] };
function answer(method, url, body, req) {
  const path = url.pathname.replace(/^\/api\/v1/, "");
  const [, a, b, c] = path.split("/");
  if (path === "/auth/me") return { ...me, organization_name: "Verma Studio", organization_id: id(9), role_id: roles[0].id, role_name: "Admin", permissions: [], grants_full_access: true, timezone: "Asia/Kolkata", google_connected: false, avatar_url: null, version: 1, ...(method === "PATCH" ? body : {}) };
  if (path === "/organizations/me") return { id: id(9), name: "Verma Studio", slug: "verma", version: 1, ai_calling_compliance_ack_at: iso(-3), created_at: iso(-90) };
  if (path === "/legal") return state.legal ? legalTexts : { published: false, signup_open: false, version: null };
  if (path === "/legal/status") return { must_agree: !state.agreed, version: legalTexts.version, changed: state.changed };
  if (path === "/legal/agree") { if (body.version !== legalTexts.version) throw new Problem(409, "The terms have changed", "terms_changed"); state.agreed = true; return undefined; }
  if (path === "/auth/me/preferences") { if (method === "PATCH") state.brief = body.wants_daily_brief; return { wants_daily_brief: state.brief }; }
  if (path === "/auth/me/departure") return state.departure;
  if (path === "/auth/me/delete" || path === "/organizations/me/delete") { state.log.push([path, body]); if (body.password !== "right-password") throw new Problem(403, "That is not your password", "wrong_password"); return path.includes("organizations") ? { accepted: true } : undefined; }
  if (path === "/auth/me/export" || path === "/organizations/me/export") return { zip: true };
  if (path === "/organizations/me/call-rules") { if (method === "PATCH") Object.assign(state.rules, body); return state.rules; }
  if (path === "/_state") return Object.assign(state, body ?? {});
  if (path === "/dashboard") return dashboard();
  if (path === "/dashboard/trend") return trend(Number(url.searchParams.get("months") ?? 6));
  if (path === "/dashboard/follow-ups") { const start = new Date(); start.setHours(0, 0, 0, 0); const end = +start + day; const t = tasks.filter((x) => !x.deleted_at).sort((x, y) => x.due_at.localeCompare(y.due_at)); const at = (x) => +new Date(x.due_at); return { overdue: t.filter((x) => (x.status === "pending" || x.status === "snoozed") && at(x) < +start), today: t.filter((x) => at(x) >= +start && at(x) < end), upcoming: t.filter((x) => (x.status === "pending" || x.status === "snoozed") && at(x) >= end), timezone: "Asia/Kolkata" }; }
  if (path === "/ai/status") return { configured: true, research_configured: true, enabled: true, tokens_used: 1200, monthly_budget: 500000, model: "demo" };
  if (/^\/ai\/leads\/[^/]+\/follow-up$/.test(path)) return { subject: body.channel === "whatsapp" ? "" : "The login screen, and what comes next", body: body.channel === "whatsapp" ? "Hello Priya, you said the login screen worries you most. Shall I show you how we solved that for another team? Ten minutes are enough, tomorrow or on Thursday." : "Hello Priya,\n\nthank you for the call on Tuesday. You said that the login screen is what worries you most, because people give up there.\n\nWe have solved that for another team, and I could show you how in ten minutes. Would tomorrow at 11 suit you, or rather Thursday?\n\nIf somebody else should be there as well, please bring them along.\n\nMaya", resting_on: ["Call on Tuesday: people give up at the login screen", "They look for a mobile app"], ask_first: ["Who else decides about the app?"] };
  if (path === "/ai/read-message") {
    const known = Boolean(body.lead_id);
    return {
      summary: "They like the plan for the app and find the price high. They want a call on Friday, together with their CFO.", intent: "objection", mood: "doubtful",
      asks: ["A call on Friday morning", "What a smaller first version would cost", "Whether their old bookings can move over"],
      next_step: "Call them with a plan for a smaller first version", next_in_days: (5 - new Date().getDay() + 7) % 7 || 7, project_type: "webapp",
      learned: { pain_points: "", budget_hints: "The price is above what was planned for this year", decision_makers: "The CFO has to agree", tech_stack: "", competitors_involved: "", objections_raised: "The price" },
      sender: known ? { name: "", role: "", email: "", phone: "", company: "", website: "" } : { name: "Priya Menon", role: "Head of Operations", email: "priya@coralbay.example", phone: "+91 98450 00000", company: "Coral Bay Resorts", website: "https://coralbay.example" },
    };
  }
  if (path === "/ai/deal-health") return opportunities.slice(3, 6).map((o, i) => ({ opportunity_id: o.id, opportunity_title: o.title, company_name: fullOpportunity(o).leads.companies.name, risk_level: pick(["high", "medium", "low"], i), reasons: ["No reply in 12 days", "Budget not confirmed"], suggested_action: "Offer a short call to settle the budget.", assessed_by_model: true, generated_at: iso(-0.4) }));
  if (a === "ai" && method === "POST" && path.endsWith("/brief")) return (briefs[b2(path)] = BRIEF);
  if (a === "ai" && path.endsWith("/brief")) return briefs[b2(path)] ?? null;
  if (a === "ai" && path.endsWith("/draft")) {
    const deal = find(opportunities, path.split("/")[3], "Opportunity");
    const version = 1 + proposals.filter((p) => p.opportunity_id === deal.id).length;
    const made = { ...proposals[0], id: randomUUID(), opportunity_id: deal.id, version, title: `Proposal for ${deal.title}`, status: "draft", created_at: new Date().toISOString() };
    proposals.push(made);
    return { proposal_id: made.id, version, title: made.title, markdown: DRAFT, tokens_used: 1840 };
  }
  if (a === "ai") return null;
  if (path === "/billing") return { plan: "scale", status: "active", access: "paid", features: ["ai", "voice_agents"], trial_ends_at: null, trial_days_left: 0, current_period_end: iso(21), cancel_at_period_end: false, seats: 10, seat_limit: 10, seats_used: 5, ai_seats: 5, ai_seat_limit: 5, ai_seats_used: agents.filter((x) => x.has_ai_seat).length, has_ai_seat: true, calls: { cents_per_minute: 20, trial_minutes: 30, incoming: { calls: 212, minutes: 640, cents: 12800, trial_minutes: 0 }, outgoing: { calls: 96, minutes: 231, cents: 4620, trial_minutes: 0 } }, has_subscription: true, can_manage: true, configured: true, plans: [["starter", "Starter", 0, []], ["growth", "Growth", 20, ["ai"]], ["scale", "Scale", 60, ["ai", "voice_agents"]]].map(([pid, name, extra, features]) => ({ id: pid, name, price_per_seat_usd: 9, ai_seat_usd: extra, features, description: `${name} plan for agencies`, available: true })) };
  if (a === "billing" && method === "POST") return { accepted: true, url: "/settings/billing", checkout_url: "/settings/billing?checkout=success" };
  if (path === "/notifications/unread-count") return { unread: notifications.filter((n) => !n.read_at).length };
  if (path === "/notifications/read-all") { notifications.forEach((n) => { n.read_at ??= new Date().toISOString(); }); return { updated: 1 }; }
  if (a === "notifications" && b) { const n = find(notifications, b, "Notification"); n.read_at = new Date().toISOString(); return n; }
  if (path === "/roles/catalog") return ["leads.read", "leads.write", "contacts.read", "contacts.write", "voice.manage"].map((key) => ({ key, name: key, description: `Allows ${key.replace(".", " ")}`, label: key, category: key.split(".")[0] }));
  if (path === "/roles") return roles;
  if (path === "/agents") return page(agents, url);
  if (a === "agents" && b) return Object.assign(agents.find((x) => x.id === b) ?? agents[0], body ?? {});
  if (path === "/lead-capture/keys") return formKeys;
  if (a === "lead-capture" && c && method === "PATCH") return Object.assign(find(formKeys, c, "Key"), body);
  if (path === "/voice-agents") return voice;
  if (path === "/voice-agents/templates") return voice.map((v, i) => ({ key: `t${i}`, name: v.name, summary: "Answers calls and books meetings.", persona_name: v.persona_name, role_title: v.role_title, avatar_key: v.avatar_key, script, data_access: access }));
  if (path === "/voice-agents/phone-numbers") return [{ id: id(60), e164_number: "+918000000000", provider: "twilio", provider_number_sid: null, assigned_voice_agent_id: voice[0].id, connected: true }];
  if (path === "/voice-agents/compliance-status") return { acknowledged: true };
  if (path === "/voice-agents/script-preview") return { preview: [{ label: "Opening", detail: script.opening, kind: "says" }, { label: "Question", detail: "What are you working on?", kind: "asks" }], disclosure_script: "This call may be recorded.", system_prompt: "You are an AI assistant who calls for Verma Studio, a software studio. Say so in your first sentence, and that the call may be recorded. Find out whether there is a real project behind the enquiry. Ask one question at a time. Never name a price that is not in the documents. If the person does not want to be called again, thank them, note it, and end the call." };
  if (path === "/voice-agents/calls/activity") return activity(Number(url.searchParams.get("days") ?? 30));
  if (path === "/voice-agents/calls") return page(calls.filter((x) => !url.searchParams.get("day") || localDay(x.created_at) === url.searchParams.get("day")).filter((x) => !url.searchParams.get("days") || new Date(x.created_at) >= since(Number(url.searchParams.get("days")))).filter((x) => !url.searchParams.get("status") || x.status === url.searchParams.get("status")).filter((x) => !url.searchParams.get("voice_agent_id") || x.voice_agent_id === url.searchParams.get("voice_agent_id")), url);
  if (a === "voice-agents" && b === "calls") return find(calls, c, "Call");
  if (a === "voice-agents" && c === "documents") return [];
  if (a === "voice-agents" && c === "controllers") return Object.assign(find(voice, b, "Agent"), { controllers: body.user_ids.map((x) => controller(agents.find((y) => y.id === x))) });
  if (a === "voice-agents" && c === "call-list") {
    if (method === "POST") { for (const x of body.contact_ids) queue.unshift({ ...queue[0], id: randomUUID(), contact_id: x, contact_name: contacts.find((y) => y.id === x).full_name, reason: "list", note: body.note, status: "waiting", detail: null, due_at: iso(0) }); return { added: body.contact_ids.length, skipped: [] }; }
    if (method === "DELETE") { const one = url.searchParams.get("entry_id"); for (const q of queue) if (q.status === "waiting" && (!one || q.id === one)) q.status = "cancelled"; return { cancelled: 1 }; }
    return page(queue, url);
  }
  if (a === "voice-agents" && b) return method === "PATCH" ? change(voice, b, body, req, "Agent") : find(voice, b, "Agent");
  if (path === "/imports/fields") { const F = (key, label, required, ...aliases) => ({ key, label, required, aliases, help: null }); const company = F("company_name", "Company", true, "company", "account"); return { max_rows_per_request: 100, kinds: { leads: [company, F("contact_name", "Contact", false, "name"), F("email", "Email", false), F("quoted_value", "Value", false, "amount")], contacts: [F("full_name", "Name", true, "name"), company, F("email", "Email", false)], companies: [F("name", "Name", true, "company"), F("website", "Website", false)] } }; }
  if (a === "imports") return { rows: body.rows.map((r, i) => ({ row_number: r.row_number ?? i + 1, status: i % 5 === 4 ? "error" : i % 3 === 2 ? "existing" : "created", message: i % 5 === 4 ? "The email is not valid" : null, warnings: [] })) };
  if (a === "bulk") { const list = db[b]; const results = body.ids.map((rid) => { const row = list.find((r) => r.id === rid); if (row && body.action === "delete") row.deleted_at = new Date().toISOString(); return { id: rid, ok: true, message: null }; }); return { succeeded: results.length, failed: 0, results }; }
  if (a === "recently-deleted" && !b) return page((db[url.searchParams.get("kind") ?? "leads"] ?? []).filter((r) => r.deleted_at).map((r) => ({ id: r.id, name: r.name ?? r.full_name ?? r.title ?? "Lead", deleted_at: r.deleted_at, deleted_by_name: me.full_name })), url);
  if (a === "recently-deleted") { const row = db[b].find((r) => r.id === c); row.deleted_at = null; return row; }
  if (a === "opportunities" && b === "by-lead") { const o = opportunities.find((x) => x.lead_id === c && !x.deleted_at); if (!o) throw new Problem(404, "No opportunity", "not_found"); return o; }
  if (a === "opportunities" && c === "proposals") { if (method === "POST") { const p = { id: randomUUID(), opportunity_id: b, version: proposals.length, row_version: 1, status: "draft", created_at: new Date().toISOString(), ...body }; proposals.push(p); return p; } return page(proposals.filter((p) => p.opportunity_id === b), url); }
  if (a === "leads" && b && c) {
    const lead = find(leads, b, "Lead");
    if (c === "tasks") { if (method === "POST") { const t = { id: randomUUID(), lead_id: b, owner_id: me.id, status: "pending", notes: null, created_at: new Date().toISOString(), version: 1, ...body }; tasks.push(t); return t; } return page(tasks.filter((t) => t.lead_id === b), url); }
    if (c === "meetings") { if (method === "POST") { const m = { id: randomUUID(), lead_id: b, owner_id: me.id, status: "scheduled", outcome: null, duration_minutes: 30, created_at: new Date().toISOString(), version: 1, ...body }; meetings.push(m); return m; } return page(meetings.filter((m) => m.lead_id === b), url); }
    if (c === "activities") { if (method === "POST") { const x = { id: randomUUID(), lead_id: b, performed_by: me.id, performed_at: new Date().toISOString(), outcome: null, metadata: null, ...body }; activities.unshift(x); return x; } return page(activities.filter((x) => x.lead_id === b), url); }
    if (c === "intelligence") return change([intel(b)], intel(b).id, body, req, "Lead intelligence");
    if (c === "opportunities") { if (method === "POST") { const o = { ...opportunities[0], id: randomUUID(), lead_id: b, title: body.title, stage: "prospect", status: "active", quoted_value: null, version: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }; opportunities.push(o); return o; } return page(opportunities.filter((o) => o.lead_id === lead.id), url); }
  }
  if (path === "/leads" && method === "POST") { const l = { ...leads[0], id: randomUUID(), ...body, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), version: 1 }; leads.unshift(l); return { lead: fullLead(l), ...fullLead(l) }; }
  if (a === "leads" && b && method === "GET") { const l = find(leads, b, "Lead"); return { lead: fullLead(l), lead_intelligence: intel(b), opportunities: opportunities.filter((o) => o.lead_id === b && !o.deleted_at).map(({ id, title, stage, status, quoted_value, currency, deal_probability, priority_score, updated_at }) => ({ id, title, stage, status, quoted_value, currency, deal_probability, priority_score, updated_at })), activities: activities.filter((x) => x.lead_id === b).slice(0, 8) }; }
  if (a === "meetings" && b) return method === "GET" ? find(meetings, b, "Meeting") : change(meetings, b, body, req, "Meeting");
  if (path === "/meetings") { const from = url.searchParams.get("scheduled_from"), to = url.searchParams.get("scheduled_to"); return page(meetings.filter((m) => (!from || m.scheduled_at >= new Date(from).toISOString()) && (!to || m.scheduled_at <= new Date(to).toISOString())).sort((x, y) => x.scheduled_at.localeCompare(y.scheduled_at)), url); }
  if (db[a]) {
    const list = db[a], full = shape[a] ?? ((x) => x);
    if (!b) {
      if (method === "POST") { const row = { id: randomUUID(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), version: 1, ...body }; list.unshift(row); return full(row); }
      return page(list.filter((r) => !r.deleted_at && (!url.searchParams.get("company_id") || r.company_id === url.searchParams.get("company_id"))).map(full), url);
    }
    if (method === "DELETE") { find(list, b, a).deleted_at = new Date().toISOString(); return undefined; }
    return full(method === "PATCH" ? change(list, b, body, req, a.slice(0, -1)) : find(list, b, a.slice(0, -1)));
  }
  throw new Problem(404, `The stand-in has no ${method} ${path}`, "not_found");
}

const b64 = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
const user = { id: me.id, aud: "authenticated", role: "authenticated", email: me.email, app_metadata: {}, user_metadata: { full_name: me.full_name }, identities: [], factors: [], created_at: iso(-90) };
const session = () => { const exp = Math.floor(Date.now() / 1000) + 86_400; return { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: me.id, aud: "authenticated", role: "authenticated", email: me.email, aal: "aal1", amr: [{ method: "password", timestamp: 1 }], session_id: id(8), exp })}.${b64("sig")}`, token_type: "bearer", expires_in: 86_400, expires_at: exp, refresh_token: "again", user }; };

createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const headers = { "Access-Control-Allow-Origin": req.headers.origin ?? "*", "Access-Control-Allow-Headers": req.headers["access-control-request-headers"] ?? "*", "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS", "Access-Control-Allow-Credentials": "true", "Access-Control-Expose-Headers": "*", "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return res.writeHead(204, headers).end();
  let text = ""; for await (const chunk of req) text += chunk;
  let body; try { body = text ? JSON.parse(text) : undefined; } catch { body = {}; }
  if (url.pathname.endsWith("/ai/chat")) {
    res.writeHead(200, { ...headers, "Content-Type": "text/event-stream" });
    await new Promise((r) => setTimeout(r, 700));
    for (const word of ANSWER.split(/(?<= )/)) { res.write(`data: ${JSON.stringify({ delta: word })}\n\n`); await new Promise((r) => setTimeout(r, 34)); }
    return res.end("data: [DONE]\n\n");
  }
  const send = (status, value) => res.writeHead(status, headers).end(value === undefined ? undefined : JSON.stringify(value));
  if (url.pathname === "/_set") { if (url.searchParams.has("delay")) delay = Number(url.searchParams.get("delay")); if (url.searchParams.has("fail")) fail = url.searchParams.get("fail"); return send(200, { delay, fail }); }
  if (url.pathname.startsWith("/auth/v1/token")) return send(200, session());
  if (url.pathname.startsWith("/auth/v1/user")) return send(200, user);
  if (url.pathname.startsWith("/auth/v1/logout")) return send(204);
  if (url.pathname.startsWith("/auth/v1")) return send(200, {});
  if (url.pathname.startsWith("/rest/v1/meetings")) return send(200, meetings.slice(0, 12));
  await new Promise((r) => setTimeout(r, delay * (0.7 + Math.random() * 0.6)));
  try {
    if (fail && `${req.method} ${url.pathname}`.includes(fail)) throw new Problem(500, "The database could not be reached.", "internal");
    const value = answer(req.method, url, body, req);
    send(value === undefined ? 204 : 200, value);
  } catch (error) {
    const p = error instanceof Problem ? error : new Problem(500, String(error.stack ?? error), "internal");
    if (!(error instanceof Problem)) console.error(req.method, url.pathname, error);
    res.writeHead(p.status, { ...headers, "Content-Type": "application/problem+json" }).end(JSON.stringify({ type: "about:blank", title: "Error", status: p.status, detail: p.detail, instance: url.pathname, code: p.code }));
  }
}).listen(54399, "127.0.0.1", () => console.log("stand-in ready"));
