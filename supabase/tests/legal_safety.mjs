// Tests 20261225000000_legal_safety.sql on a Postgres in memory; touches no real database.
// Needs: npm install --no-save --prefix supabase/tests @electric-sql/pglite    Then: node supabase/tests/legal_safety.mjs
import { open } from "./database.mjs";
import assert from "node:assert/strict";
const db = await open();
const q = async (sql, p) => (await db.query(sql, p)).rows;
const one = async (sql, p) => (await q(sql, p))[0];
const fails = async (sql, p, re) => { await assert.rejects(db.query(sql, p), (e) => { assert.match(e.message, re); return true; }); };
/** As someone signed in through the API of Supabase, or as its service role. */
const as = async (role, uid, work) => {
  await db.exec(`SET ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false)`);
  try { return await work(); } finally { await db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false)"); }
};
const signUp = async (email, meta) => (await one("INSERT INTO auth.users (email, raw_user_meta_data) VALUES ($1, $2) RETURNING id", [email, meta])).id;
const user = (id) => one("SELECT * FROM users WHERE id = $1", [id]);
let step = "";
const say = (s) => { step = s; console.log("ok  " + s); };

// --- signing up
const ada = await signUp("ada@acme.test", { full_name: "Ada", organization_name: "Acme", agreed_terms: "2026-12-25" });
const org = (await user(ada)).organization_id;
assert.equal((await q("SELECT * FROM legal_acceptances WHERE user_id = $1", [ada])).length, 1);
const odd = await signUp("odd@x.test", { agreed_terms: "2026-99-99" });
assert.equal((await q("SELECT * FROM legal_acceptances WHERE user_id = $1", [odd])).length, 0);
assert.ok(await user(odd));
say("agreeing at sign-up is recorded, and a bad date stops nobody");

const agentRole = (await one("SELECT id FROM roles WHERE organization_id = $1 AND name = 'Agent'", [org])).id;
const adminRole = (await one("SELECT id FROM roles WHERE organization_id = $1 AND name = 'Admin'", [org])).id;
const join = async (email, name, role) => {
  const invite = (await one("INSERT INTO org_invites (organization_id, email, role_id, created_by) VALUES ($1, $2, $3, $4) RETURNING id", [org, email, role, ada])).id;
  return signUp(email, { full_name: name, invite_token: invite });
};
const bob = await join("bob@acme.test", "Bob", agentRole);
assert.equal((await user(bob)).organization_id, org);

// --- consent
const company = (await one("INSERT INTO companies (name, created_by) VALUES ('Tide', $1) RETURNING id", [ada])).id;
const contact = (await one("INSERT INTO contacts (company_id, full_name, phone, email) VALUES ($1, 'Cy', '+4412', 'cy@tide.test') RETURNING id", [company])).id;
await as("authenticated", ada, async () => {
  await fails("UPDATE contacts SET ai_call_consent = true WHERE id = $1", [contact], /Say how/);
  await db.query("UPDATE contacts SET ai_call_consent = true, ai_call_consent_source = 'written' WHERE id = $1", [contact]);
});
let c = await one("SELECT * FROM contacts WHERE id = $1", [contact]);
assert.equal(c.ai_call_consent_recorded_by, ada); assert.ok(c.ai_call_consent_at);
await as("service_role", null, () => db.query("UPDATE contacts SET ai_call_consent = false, ai_call_opted_out_at = now() WHERE id = $1", [contact]));
c = await one("SELECT * FROM contacts WHERE id = $1", [contact]);
assert.equal(c.ai_call_consent_source, null); assert.ok(c.ai_call_opted_out_at);
await as("authenticated", ada, async () => {
  await fails("UPDATE contacts SET ai_call_consent = true, ai_call_consent_source = 'verbal' WHERE id = $1", [contact], /asked not to be called again/);
  await db.query("UPDATE contacts SET ai_call_consent = true, ai_call_consent_source = 'verbal', ai_call_consent_note = 'Rang us on Monday' WHERE id = $1", [contact]);
  await fails("UPDATE contacts SET timezone = 'Mars/Base' WHERE id = $1", [contact], /not a time zone/);
  await db.query("UPDATE contacts SET timezone = 'Europe/London', role = 'CTO' WHERE id = $1", [contact]);
});
c = await one("SELECT * FROM contacts WHERE id = $1", [contact]);
assert.equal(c.ai_call_opted_out_at, null);
assert.ok((await q("SELECT * FROM audit_log WHERE record_id = $1 AND 'ai_call_consent' = ANY (changed_columns)", [contact])).length >= 3);
say("consent needs a reason, a refusal sticks, and the history is kept");

// --- limits
await fails("UPDATE organizations SET ai_call_hours_end = 22 WHERE id = $1", [org], /call_hours/);
await fails("UPDATE organizations SET ai_call_hours_start = 20 WHERE id = $1", [org], /call_hours/);
await fails("UPDATE organizations SET call_retention_days = 1 WHERE id = $1", [org], /retention/);
say("hours can't go beyond 8 to 21, nor retention below a week");

// --- things to delete
const lead = (await one("INSERT INTO leads (project_type, lead_source, company_id, owner_id, primary_contact_id) SELECT (enum_range(NULL::project_type))[1], (enum_range(NULL::lead_source))[1], $1::uuid, $2::uuid, $3::uuid RETURNING id", [company, bob, contact])).id;
const opp = (await one("SELECT id FROM opportunities WHERE lead_id = $1", [lead])) ?? (await one("INSERT INTO opportunities (lead_id, owner_id, title) VALUES ($1, $2, 'Build') RETURNING id", [lead, bob]));
await db.query("INSERT INTO proposals (opportunity_id, title, file_url, created_by) VALUES ($1, 'P', 'opp/file.pdf', $2)", [opp.id, bob]);
await db.query("INSERT INTO tasks (lead_id, owner_id, title, due_at) VALUES ($1, $2, 'Call', now())", [lead, bob]);
await db.query("INSERT INTO meetings (owner_id, title, scheduled_at) VALUES ($1, 'Dentist', now())", [bob]);
await db.query("INSERT INTO meetings (owner_id, lead_id, title, scheduled_at) VALUES ($1, $2, 'Demo', now())", [bob, lead]);
const agent = (await one("INSERT INTO voice_agents (name, system_prompt, disclosure_script, created_by, platform_assistant_id) VALUES ('V', 'p', 'd', $1, 'asst-1') RETURNING id", [ada])).id;
const number = (await one("INSERT INTO phone_numbers (e164_number, created_by, assigned_voice_agent_id) VALUES ('+1555', $1, $2) RETURNING id", [ada, agent])).id;
await db.query("UPDATE voice_agents SET phone_number_id = $1 WHERE id = $2", [number, agent]);
await db.query("INSERT INTO voice_agent_documents (voice_agent_id, filename, file_url, uploaded_by) VALUES ($1, 'f', 'va/doc.pdf', $2)", [agent, ada]);
const call = async (age, ref) => (await one(`INSERT INTO calls (organization_id, voice_agent_id, contact_id, lead_id, direction, status, provider_call_id, to_number, from_number, recording_url, transcript, summary, created_at)
  VALUES ($1, $2, $3, $4, 'outbound', 'completed', $5, '+4412', '+1555', 'https://rec', 'Hello', 'Short', now() - make_interval(days => $6)) RETURNING id`, [org, agent, contact, lead, ref, age])).id;
const old = await call(200, "prov-old"), fresh = await call(5, "prov-new");
await db.query("INSERT INTO activities (lead_id, type, description, actor_type, metadata) VALUES ($1, 'call', 'x', 'system', $2)", [lead, { call_id: old, recording_url: "https://rec" }]);

const extra = (await one("INSERT INTO voice_agent_documents (voice_agent_id, filename, file_url, uploaded_by) VALUES ($1, 'g', 'va/old.pdf', $2) RETURNING id", [agent, ada])).id;
await as("authenticated", ada, () => db.query("DELETE FROM voice_agent_documents WHERE id = $1", [extra]));
assert.deepEqual((await q("SELECT kind, ref FROM erasures")), [{ kind: "voice_document", ref: "va/old.pdf" }]);
say("deleting a document also has its file deleted");

// --- nobody but the service role
for (const role of ["anon", "authenticated"]) for (const f of ["forget_user('" + ada + "')", "close_organization('" + org + "')", "purge_organization('" + org + "')", "expire_call_content()", "erase_call_content('{}')", "purge_deleted_records()", "prune_history()"])
  await as(role, bob, () => fails(`SELECT public.${f}`, [], /permission denied/));
await as("authenticated", bob, async () => { await fails("SELECT * FROM erasures", [], /permission denied/); await fails("INSERT INTO legal_acceptances (user_id, organization_id, version, via) VALUES ($1, $2, '2030-01-01', 'app')", [bob, org], /permission denied/); assert.equal((await q("SELECT * FROM legal_acceptances")).length, 0); });
say("no signed-in user and no stranger can call the deleting functions");

// --- retention
await db.query("UPDATE organizations SET call_retention_days = NULL WHERE id = $1", [org]);
assert.equal((await one("SELECT expire_call_content() n")).n, 0);
await db.query("UPDATE organizations SET call_retention_days = 180 WHERE id = $1", [org]);
assert.equal((await as("service_role", null, () => one("SELECT expire_call_content() n"))).n, 1);
assert.equal((await one("SELECT expire_call_content() n")).n, 0);
const was = await one("SELECT * FROM calls WHERE id = $1", [old]);
assert.deepEqual([was.recording_url, was.transcript, was.summary], [null, null, "Short"]);
assert.equal((await one("SELECT transcript FROM calls WHERE id = $1", [fresh])).transcript, "Hello");
assert.equal((await one("SELECT metadata FROM activities WHERE metadata->>'call_id' = $1", [old])).metadata.recording_url, undefined);
assert.deepEqual((await q("SELECT ref FROM erasures WHERE kind = 'voice_call'")).map((r) => r.ref), ["prov-old"]);
say("only recordings past the limit go, and only where a limit is set");

// --- leaving
await as("authenticated", bob, () => fails("UPDATE users SET is_active = false WHERE id = $1", [bob], /Only an admin/));
await fails("DELETE FROM auth.users WHERE id = $1", [ada], /last full-access user/);
assert.ok(await one("SELECT id FROM auth.users WHERE id = $1", [ada]));
await db.query("DELETE FROM auth.users WHERE id = $1", [bob]);
const gone = await user(bob);
assert.deepEqual([gone.full_name, gone.is_active, gone.email.endsWith("@deleted.invalid")], ["Deleted user", false, true]);
for (const t of ["leads", "opportunities", "tasks"]) assert.deepEqual((await q(`SELECT DISTINCT owner_id FROM ${t}`)).map((r) => r.owner_id), [ada], t);
assert.deepEqual((await q("SELECT title, owner_id FROM meetings")), [{ title: "Demo", owner_id: ada }]);
await fails("UPDATE users SET is_active = true WHERE id = $1", [bob], /was deleted/);
await as("authenticated", ada, () => fails("UPDATE users SET deleted_at = now() WHERE id = $1", [ada], /through Supabase Auth/));
await as("authenticated", ada, () => db.query("DELETE FROM roles WHERE id = $1", [agentRole]));
assert.equal((await q("SELECT 1 FROM roles WHERE id = $1", [agentRole])).length, 0);
const again = await signUp("bob@acme.test", { full_name: "Bob" });
assert.notEqual((await user(again)).organization_id, org);
say("a deleted account leaves its work to an admin, and its own calendar to nobody");

// --- records deleted long ago
await as("authenticated", ada, () => db.query("SELECT soft_delete_lead($1)", [lead]));
await as("authenticated", ada, () => db.query("SELECT soft_delete_contact($1)", [contact]));
assert.equal((await one("SELECT purge_deleted_records() n")).n, 0);
await db.exec("UPDATE leads SET deleted_at = now() - interval '40 days'; UPDATE contacts SET deleted_at = now() - interval '31 days'");
assert.ok((await one("SELECT purge_deleted_records() n")).n >= 2);
assert.equal((await q("SELECT 1 FROM contacts")).length + (await q("SELECT 1 FROM leads")).length, 0);
const after = await one("SELECT * FROM calls WHERE id = $1", [fresh]);
assert.deepEqual([after.contact_id, after.lead_id, after.to_number, after.transcript, after.summary], [null, null, "deleted", null, null]);
const traces = JSON.stringify(await q("SELECT old_values, new_values FROM audit_log"));
assert.ok(!traces.includes("cy@tide.test") && !traces.includes("+4412"), traces);
assert.ok((await q("SELECT 1 FROM erasures WHERE ref = 'opp/file.pdf'")).length === 1);
assert.equal((await q("SELECT 1 FROM companies WHERE id = $1", [company])).length, 1);
say("a contact deleted 30 days ago is really gone, also from the history and the call log");

// --- the whole workspace
assert.equal((await one("SELECT purge_organization($1) done", [org])).done, false);
const lead2 = (await one("INSERT INTO leads (project_type, lead_source, company_id, owner_id) SELECT (enum_range(NULL::project_type))[1], (enum_range(NULL::lead_source))[1], $1::uuid, $2::uuid RETURNING id", [company, ada])).id;
await db.query("INSERT INTO marketing_channel_metrics (organization_id, channel, period_start) SELECT $1, 'x', now() WHERE false", [org]).catch(() => {});
await as("service_role", null, () => db.query("SELECT close_organization($1)", [org]));
await as("authenticated", ada, async () => { assert.equal((await q("SELECT 1 FROM leads")).length, 0); assert.equal((await q("SELECT 1 FROM companies")).length, 0); });
assert.equal((await as("service_role", null, () => one("SELECT purge_organization($1) done", [org]))).done, true);
const tables = await q("SELECT table_name t FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'organization_id'");
for (const { t } of tables) assert.equal((await q(`SELECT 1 FROM ${t} WHERE organization_id = $1`, [org])).length, 0, t);
assert.equal((await q("SELECT 1 FROM organizations WHERE id = $1", [org])).length, 0);
assert.ok((await user(odd)) && (await user(again)), "others are untouched");
console.log("    left for the worker:", (await q("SELECT kind, count(*)::int n FROM erasures GROUP BY 1 ORDER BY 1")).map((r) => `${r.kind} ${r.n}`).join(", "));
for (const { ref } of await q("SELECT ref FROM erasures WHERE kind = 'auth_user'")) await db.query("DELETE FROM auth.users WHERE id = $1", [ref]);
assert.equal((await one("SELECT count(*)::int n FROM auth.users WHERE id = $1", [ada])).n, 0);
await db.query("SELECT prune_history()");
say(`a deleted workspace leaves nothing in any of ${tables.length} tables`);
