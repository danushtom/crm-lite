// Tests 20261226000000_ai_seats_and_calls.sql on a Postgres in memory; touches no real database.
// Needs: npm install --no-save --prefix supabase/tests @electric-sql/pglite    Then: node supabase/tests/ai_seats_and_calls.mjs
import { open } from "./database.mjs";
import assert from "node:assert/strict";
const db = await open();
const q = async (sql, p) => (await db.query(sql, p)).rows;
const one = async (sql, p) => (await q(sql, p))[0];
const fails = async (sql, p, re) => { await assert.rejects(db.query(sql, p), (e) => { assert.match(e.message, re); return true; }); };
const as = async (role, uid, work) => {
  await db.exec(`SET ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false)`);
  try { return await work(); } finally { await db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false)"); }
};
const say = (s) => console.log("ok  " + s);
const signUp = async (email, meta) => (await one("INSERT INTO auth.users (email, raw_user_meta_data) VALUES ($1, $2) RETURNING id", [email, meta])).id;

const ada = await signUp("ada@acme.test", { full_name: "Ada", organization_name: "Acme" });
const org = (await one("SELECT organization_id o FROM users WHERE id = $1", [ada])).o;
const role = (await one("SELECT id FROM roles WHERE organization_id = $1 AND name = 'Agent'", [org])).id;
const join = async (email, name) => {
  const invite = (await one("INSERT INTO org_invites (organization_id, email, role_id, created_by) VALUES ($1, $2, $3, $4) RETURNING id", [org, email, role, ada])).id;
  return signUp(email, { full_name: name, invite_token: invite });
};
const bob = await join("bob@acme.test", "Bob"), cat = await join("cat@acme.test", "Cat"), dan = await join("dan@acme.test", "Dan");
const eve = await signUp("eve@other.test", { full_name: "Eve", organization_name: "Other" });
const seats = async () => (await q("SELECT full_name n FROM users WHERE organization_id = $1 AND has_ai_seat ORDER BY created_at", [org])).map((r) => r.n);
const may = async (who) => (await one("SELECT has_ai_seat($1) y", [who])).y;

// --- seats
assert.ok(await may(bob));
say("on trial everyone may use AI");
await db.query("UPDATE organization_subscriptions SET plan = 'scale', status = 'active', seats = 4, ai_seats = 2 WHERE organization_id = $1", [org]);
assert.equal(await may(bob), false);
await as("service_role", null, () => db.query("SELECT fit_ai_seats($1)", [org]));
assert.equal((await seats()).length, 2); assert.ok((await seats()).includes("Ada"));
await db.query("UPDATE users SET has_ai_seat = false WHERE organization_id = $1", [org]);
await as("authenticated", ada, async () => {
  await db.query("UPDATE users SET has_ai_seat = true WHERE id = $1", [ada]);
  await db.query("UPDATE users SET has_ai_seat = true WHERE id = $1", [bob]);
  await fails("UPDATE users SET has_ai_seat = true WHERE id = $1", [cat], /All 2 AI seats are taken/);
});
await as("authenticated", cat, () => fails("UPDATE users SET has_ai_seat = true WHERE id = $1", [cat], /Only an admin/));
await as("authenticated", bob, () => fails("UPDATE users SET has_ai_seat = false WHERE id = $1", [bob], /Only an admin/));
await as("authenticated", ada, () => db.query("UPDATE users SET is_active = false WHERE id = $1", [bob]));
assert.deepEqual(await seats(), ["Ada"]);
await as("authenticated", ada, () => db.query("UPDATE users SET is_active = true WHERE id = $1", [bob]));
await as("authenticated", ada, () => db.query("UPDATE users SET has_ai_seat = true WHERE id = $1", [bob]));
await db.query("UPDATE organization_subscriptions SET ai_seats = 1 WHERE organization_id = $1", [org]);
await db.query("SELECT fit_ai_seats($1)", [org]);
assert.deepEqual(await seats(), ["Ada"]);
await db.query("UPDATE organization_subscriptions SET ai_seats = 2 WHERE organization_id = $1", [org]);
await as("authenticated", ada, () => db.query("UPDATE users SET has_ai_seat = true WHERE id = $1", [bob]));
say("never more AI seats than paid for, and only an admin hands them out");

// --- sharing
const agent = await as("authenticated", ada, async () => (await one("INSERT INTO voice_agents (name, system_prompt, disclosure_script, created_by) VALUES ('V', 'p', 'd', $1) RETURNING id", [ada])).id);
const other = await as("authenticated", ada, async () => (await one("INSERT INTO voice_agents (name, system_prompt, disclosure_script, created_by) VALUES ('W', 'p', 'd', $1) RETURNING id", [ada])).id);
const sees = (who) => as("authenticated", who, async () => (await q("SELECT name FROM voice_agents ORDER BY name")).map((r) => r.name));
assert.deepEqual(await sees(bob), []);
await as("authenticated", bob, () => fails("INSERT INTO voice_agent_controllers (voice_agent_id, user_id) VALUES ($1, $2)", [agent, bob], /row-level security/));
await as("authenticated", ada, async () => {
  await db.query("INSERT INTO voice_agent_controllers (voice_agent_id, user_id, added_by) VALUES ($1, $2, $3), ($1, $4, $3)", [agent, bob, ada, cat]);
  await fails("INSERT INTO voice_agent_controllers (voice_agent_id, user_id) VALUES ($1, $2)", [agent, eve], /not in your workspace/);
});
await as("authenticated", eve, () => fails("INSERT INTO voice_agent_controllers (voice_agent_id, user_id) VALUES ($1, $2)", [agent, eve], /not in your workspace|row-level/));
assert.deepEqual([await sees(ada), await sees(bob), await sees(cat), await sees(dan), await sees(eve)], [["V", "W"], ["V"], ["V"], [], []]);
const edit = (who, id, set) => as("authenticated", who, async () => (await db.query(`UPDATE voice_agents SET ${set} WHERE id = $1`, [id])).affectedRows);
assert.equal(await edit(bob, agent, "is_active = false"), 1);
assert.equal(await edit(bob, other, "is_active = false"), 0);
assert.equal(await edit(cat, agent, "is_active = true"), 0, "shared, but without an AI seat");
await as("authenticated", bob, () => fails("UPDATE voice_agents SET monthly_call_limit = 9 WHERE id = $1", [agent], /Only an admin/));
await as("authenticated", bob, () => fails("UPDATE voice_agents SET negotiation = '{\"on\": true}' WHERE id = $1", [agent], /Only an admin/));
await as("authenticated", bob, async () => { await db.query("INSERT INTO voice_agent_documents (voice_agent_id, filename, file_url, uploaded_by) VALUES ($1, 'f', 'u', $2)", [agent, bob]); await fails("INSERT INTO voice_agent_documents (voice_agent_id, filename, file_url, uploaded_by) VALUES ($1, 'f', 'u', $2)", [other, bob], /row-level/); });
await db.query("UPDATE users SET has_ai_seat = false WHERE id = $1", [ada]);
await as("authenticated", ada, async () => { await db.query("UPDATE voice_agents SET monthly_call_limit = 3 WHERE id = $1", [agent]); await fails("UPDATE voice_agents SET script = '{\"goal\": \"custom\"}' WHERE id = $1", [agent], /needs an AI seat/); });
await db.query("UPDATE users SET has_ai_seat = true WHERE id = $1", [ada]);
say("people see and control the agents shared with them, with an AI seat, and limits stay with admins");

// --- calls and limits
const start = (dir, ref = null, who = agent, trial = null) => as("service_role", null, async () => (await one("SELECT open_call($1, $2, '+1', '+2', p_provider_call_id => $3, p_trial_minutes => $4) r", [who, dir, ref, trial])).r);
await as("authenticated", ada, () => fails("SELECT open_call($1, 'inbound', '+1', '+2')", [agent], /permission denied/));
const a = await start("inbound", "p1"), again = await start("inbound", "p1");
assert.equal(a.call.id, again.call.id); assert.equal(a.call.status, "in_progress"); assert.equal(a.call.organization_id, org);
await start("outbound"); await start("outbound");
assert.deepEqual([(await start("outbound")).refused, (await start("outbound")).limit], ["agent_limit", 3]);
await db.query("UPDATE calls SET status = 'failed' WHERE id = (SELECT id FROM calls WHERE direction = 'outbound' LIMIT 1)");
assert.ok((await start("outbound")).call, "a call that failed doesn't count");
await db.query("UPDATE organizations SET ai_calls_in_limit = 1, ai_calls_out_limit = 0 WHERE id = $1", [org]);
assert.equal((await start("inbound", "p2", other)).refused, "workspace");
assert.equal((await start("outbound", null, other)).refused, "workspace");
await db.query("UPDATE organizations SET ai_calls_in_limit = NULL WHERE id = $1", [org]);
assert.ok((await start("inbound", "p3", other)).call);
const seesCalls = (who) => as("authenticated", who, async () => (await q("SELECT 1 FROM calls")).length);
assert.deepEqual([await seesCalls(ada) > 4, await seesCalls(bob), await seesCalls(dan), await seesCalls(eve)], [true, 4, 0, 0]);
say("limits hold for a workspace, for each direction and for each agent");

// --- money
await db.query("UPDATE calls SET status = 'completed', duration_seconds = 61 WHERE id = $1", [a.call.id]);
const close = () => as("service_role", null, async () => (await one("SELECT close_call($1, 15) y", [a.call.id])).y);
assert.deepEqual([await close(), await close()], [true, false]);
const usage = await one("SELECT * FROM call_usage");
assert.deepEqual([usage.minutes, usage.cents, usage.is_trial, usage.direction], [2, 30, false, "inbound"]);
const missed = (await one("SELECT id FROM calls WHERE status = 'failed'")).id;
await db.query("SELECT close_call($1, 15)", [missed]);
assert.equal((await q("SELECT 1 FROM call_usage")).length, 1);
await as("authenticated", ada, async () => assert.deepEqual((await q("SELECT direction, calls::int, minutes::int, cents::int FROM call_usage_this_month()")), [{ direction: "inbound", calls: 1, minutes: 2, cents: 30 }]));
await as("authenticated", bob, async () => { assert.equal((await q("SELECT * FROM call_usage")).length, 0); await fails("INSERT INTO call_usage (call_id, organization_id, direction, seconds, minutes, cents, is_trial) VALUES (gen_random_uuid(), $1, 'inbound', 1, 1, 0, false)", [org], /permission denied/); });
const theirs = (await one("SELECT organization_id o FROM users WHERE id = $1", [eve])).o;
const trialAgent = (await one("INSERT INTO voice_agents (name, system_prompt, disclosure_script, created_by) VALUES ('T', 'p', 'd', $1) RETURNING id", [eve])).id;
const t = await start("inbound", "t1", trialAgent, 2);
await db.query("UPDATE calls SET status = 'completed', duration_seconds = 120 WHERE id = $1", [t.call.id]);
await db.query("SELECT close_call($1, 15)", [t.call.id]);
assert.equal((await one("SELECT is_trial y FROM call_usage WHERE organization_id = $1", [theirs])).y, true);
assert.equal((await start("inbound", "t2", trialAgent, 2)).refused, "trial");
say("each call is billed once, by the started minute, and the trial has an end");

// --- waiting calls
const company = (await one("INSERT INTO companies (name, created_by) VALUES ('Tide', $1) RETURNING id", [ada])).id;
const contact = async (name, phone) => (await one("INSERT INTO contacts (company_id, full_name, phone) VALUES ($1, $2, $3) RETURNING id", [company, name, phone])).id;
const people = []; for (let i = 0; i < 5; i++) people.push(await contact("P" + i, "+91 98450-0000" + i));
await db.query("UPDATE calls SET status = 'completed'");
for (const p of people) await db.query("INSERT INTO call_queue (voice_agent_id, contact_id, reason, created_by) VALUES ($1, $2, 'list', $3)", [agent, p, ada]);
await fails("INSERT INTO call_queue (voice_agent_id, contact_id, reason) VALUES ($1, $2, 'form')", [agent, people[0]], /call_queue_once_idx/);
const claimed = await as("service_role", null, () => q("SELECT * FROM claim_queued_calls(20, 3)"));
assert.equal(claimed.length, 3); assert.ok(claimed.every((c) => c.status === "calling" && c.attempts === 1 && c.organization_id === org));
await as("authenticated", bob, async () => { assert.equal((await q("SELECT 1 FROM call_queue")).length, 5); assert.equal((await db.query("UPDATE call_queue SET status = 'done'").catch(() => ({ affectedRows: 0 }))).affectedRows, 0); });
await as("authenticated", dan, async () => assert.equal((await q("SELECT 1 FROM call_queue")).length, 0));
assert.equal((await one("SELECT phone_key k FROM contacts WHERE id = $1", [people[2]])).k, "450000002".slice(-9).length === 9 ? "845000002" : "");
say("a list is worked through a few calls at a time, one place in the list for each person");

// --- offers
await db.query("INSERT INTO call_offers (call_id, item, currency, list_price, their_offer, our_offer, result) VALUES ($1, 'Site', 'USD', 1000, 700, 900, 'countered')", [a.call.id]);
const offers = (who) => as("authenticated", who, async () => (await q("SELECT 1 FROM call_offers")).length);
assert.deepEqual([await offers(ada), await offers(bob), await offers(dan), await offers(eve)], [1, 1, 0, 0]);
say("offers are seen by whoever sees the call");

// --- leaving
const number = (await one("INSERT INTO phone_numbers (e164_number, created_by, platform_number_id) VALUES ('+1555', $1, 'pn-1') RETURNING id", [ada])).id;
await as("authenticated", ada, () => db.query("DELETE FROM phone_numbers WHERE id = $1", [number]));
assert.equal((await q("SELECT 1 FROM erasures WHERE kind = 'voice_number' AND ref = 'pn-1'")).length, 1);
await db.query("INSERT INTO phone_numbers (e164_number, created_by, platform_number_id) VALUES ('+1556', $1, 'pn-2')", [ada]);
await db.query("INSERT INTO lead_capture_keys (created_by, key, name, call_back_agent_id) VALUES ($1, 'lck_x', 'Form', $2)", [ada, agent]);
await db.query("DELETE FROM auth.users WHERE id = $1", [bob]);
assert.equal((await q("SELECT 1 FROM voice_agent_controllers WHERE user_id = $1", [bob])).length, 0);
await db.query("SELECT close_organization($1)", [org]);
assert.equal((await one("SELECT purge_organization($1) y", [org])).y, true);
for (const { t } of await q("SELECT table_name t FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'organization_id'")) assert.equal((await q(`SELECT 1 FROM ${t} WHERE organization_id = $1`, [org])).length, 0, t);
assert.equal((await q("SELECT 1 FROM erasures WHERE ref = 'pn-2'")).length, 1);
assert.ok((await q("SELECT 1 FROM call_usage WHERE organization_id = $1", [theirs])).length);
say("a deleted person controls nothing, and a deleted workspace leaves nothing");
for (const fn of ["fit_ai_seats('" + org + "')", "close_call('" + org + "', 1)", "claim_queued_calls()", "on_trial('" + org + "')"]) for (const r of ["anon", "authenticated"]) await as(r, eve, () => fails("SELECT " + fn, [], /permission denied/));
say("nobody signed in can open, close or claim calls");
