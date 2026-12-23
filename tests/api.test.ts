import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { eq } from "drizzle-orm";
import { auditLogs, db, institutions, integrations, prospects, suppressions } from "@/server/db";
import { sign } from "@/server/crypto";
import { forgetTokens } from "@/server/providers/snov";
import { api, connectGmail, network, person, reset, user } from "./helpers";

beforeEach(async () => { await reset(); forgetTokens(); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

test("setup creates one owner, then closes", async () => {
  const body = { name: "Founder", email: "F@ccr.test", password: "a-long-password" };
  expect((await api("GET", "/auth/state")).body.needsSetup).toBe(true);
  const r = await api("POST", "/auth/setup", { body });
  expect(r.status).toBe(200);
  expect(r.headers.get("set-cookie")).toMatch(/HttpOnly; SameSite=Lax/);
  expect((await api("POST", "/auth/setup", { body: { ...body, email: "x@y.test" } })).status).toBe(409);
});

test("production setup needs the setup token", async () => {
  const body = { name: "F", email: "f@ccr.test", password: "a-long-password" };
  vi.stubEnv("NODE_ENV", "production");
  expect((await api("POST", "/auth/setup", { body })).status).toBe(403);
  vi.stubEnv("SETUP_TOKEN", "abc");
  expect((await api("POST", "/auth/setup", { body: { ...body, setupToken: "no" } })).status).toBe(403);
  expect((await api("POST", "/auth/setup", { body: { ...body, setupToken: "abc" } })).status).toBe(200);
});

test("login, logout and rate limiting", async () => {
  await api("POST", "/auth/setup", { body: { name: "F", email: "f@ccr.test", password: "a-long-password" } });
  const ok = await api("POST", "/auth/login", { body: { email: "f@ccr.test", password: "a-long-password" } });
  const token = ok.headers.get("set-cookie")!.match(/ccr_session=([^;]+)/)![1];
  expect((await api("GET", "/me", { token })).status).toBe(200);
  await api("POST", "/auth/logout", { token });
  expect((await api("GET", "/me", { token })).status).toBe(401);
  const codes = [];
  for (let i = 0; i < 9; i++) codes.push((await api("POST", "/auth/login", { body: { email: "f@ccr.test", password: "bad" } })).status);
  expect(codes[0]).toBe(401);
  expect(codes.at(-1)).toBe(429);
});

test("routes need a session, owner routes need the owner, and other sites are refused", async () => {
  for (const p of ["/prospects", "/dashboard", "/settings", "/integrations", "/audit"]) expect((await api("GET", p)).status).toBe(401);
  const m = await user("member"), o = await user("owner");
  expect((await api("GET", "/audit", { token: m.token })).status).toBe(403);
  expect((await api("POST", "/integrations/apollo", { token: m.token, body: { apiKey: "k" } })).status).toBe(403);
  expect((await api("POST", "/prospects", { token: o.token, body: { firstName: "A" }, headers: { origin: "https://evil.test" } })).status).toBe(403);
  await api("PATCH", `/users/${m.id}`, { token: o.token, body: { active: false } });
  expect((await api("GET", "/me", { token: m.token })).status).toBe(401);
});

test("institutions and prospects: create, edit, filter, archive, reject duplicates", async () => {
  const { token } = await user();
  const bank = await api("POST", "/institutions", { token, body: { name: "Test Bank", website: "www.testbank.ae", country: "United Arab Emirates" } });
  expect(bank.body).toMatchObject({ domain: "testbank.ae", website: "https://www.testbank.ae" });
  expect((await api("POST", "/institutions", { token, body: { name: "Other", website: "testbank.ae" } })).status).toBe(409);
  const p = await api("POST", "/prospects", { token, body: { firstName: "Sara", email: "SARA@testbank.ae", institutionId: bank.body.id, jobTitle: "Chief Risk Officer" } });
  expect(p.body.email).toBe("sara@testbank.ae");
  expect((await api("POST", "/prospects", { token, body: { firstName: "Dup", email: "sara@testbank.ae" } })).status).toBe(409);
  expect((await api("POST", "/prospects", { token, body: { firstName: "X", email: "nope" } })).status).toBe(422);
  expect((await api("GET", "/prospects?title=risk&contact=email", { token })).body.total).toBe(1);
  expect((await api("GET", "/prospects?q=100%25", { token })).body.total).toBe(0);
  await api("PATCH", `/prospects/${p.body.id}`, { token, body: { stage: "evaluation" } });
  const d = await api("GET", `/prospects/${p.body.id}`, { token });
  expect(d.body.activities.map((a: any) => a.summary)).toContain("Moved from Identified to Evaluation");
  await api("PATCH", `/prospects/${p.body.id}`, { token, body: { archived: true } });
  expect((await api("GET", "/prospects", { token })).body.total).toBe(0);
  expect((await api("GET", "/prospects/not-a-uuid", { token })).status).toBe(404);
});

test("the UAE directory and CSV imports can be repeated safely", async () => {
  const { token } = await user();
  const a = await api("POST", "/institutions/import-uae", { token });
  const b = await api("POST", "/institutions/import-uae", { token });
  expect(a.body.added).toBeGreaterThan(15);
  expect(b.body.added).toBe(0);
  const csv = "first name,last name,email,bank,title\nSara,Ali,sara@x.ae,New Bank,CRO\nSara,Ali,sara@x.ae,New Bank,CRO\n,,bad,,\n";
  expect((await api("POST", "/prospects/import", { token, body: { csv } })).body).toMatchObject({ added: 1, skipped: [expect.stringContaining("already exists"), expect.stringContaining("missing name")] });
});

test("API keys are checked first, stored encrypted and never returned", async () => {
  const { token } = await user();
  network(() => ({ status: 401, json: { error: "Invalid key" } }));
  const bad = await api("POST", "/integrations/apollo", { token, body: { apiKey: "wrong-key" } });
  expect(bad.status).toBe(502);
  expect(await db.select().from(integrations)).toEqual([]);
  network(() => ({ json: { people: [] } }));
  expect((await api("POST", "/integrations/apollo", { token, body: { apiKey: "real-key-123" } })).status).toBe(200);
  expect((await db.select().from(integrations))[0].secret).not.toContain("real-key-123");
  expect(JSON.stringify((await api("GET", "/integrations", { token })).body)).not.toContain("real-key-123");
  expect(JSON.stringify(await db.select().from(auditLogs))).not.toContain("real-key-123");
});

test("Apollo: search, import, then enrich the same record", async () => {
  const { token } = await user();
  expect((await api("POST", "/discovery/people", { token, body: { provider: "apollo" } })).body.code).toBe("not_connected");
  const calls = network((c) => {
    if (c.url.endsWith("/people/match")) return { json: { person: { id: "ap1", first_name: "Sara", last_name: "Alameri", email: "sara@adcb.com", email_status: "verified", organization: { name: "ADCB", primary_domain: "adcb.com" } } } };
    return { json: { total_entries: 40, people: [{ id: "ap1", first_name: "Sara", last_name_obfuscated: "Al***i", title: "CRO", has_email: true, organization: { name: "ADCB", primary_domain: "adcb.com" } }] } };
  });
  await api("POST", "/integrations/apollo", { token, body: { apiKey: "k" } });
  const s = await api("POST", "/discovery/people", { token, body: { provider: "apollo", titles: ["Chief Risk Officer"], country: "United Arab Emirates" } });
  expect(s.body).toMatchObject({ total: 40, hasMore: true });
  expect(calls.at(-1)!.body).toMatchObject({ person_titles: ["Chief Risk Officer"], organization_locations: ["United Arab Emirates"] });
  const first = await api("POST", "/discovery/import-people", { token, body: { people: s.body.results } });
  const again = await api("POST", "/discovery/import-people", { token, body: { people: s.body.results } });
  expect([first.body.created, again.body.merged]).toEqual([1, 1]);
  await api("POST", `/prospects/${first.body.ids[0]}/enrich`, { token, body: { provider: "apollo" } });
  const [p] = await db.select().from(prospects);
  expect(p).toMatchObject({ lastName: "Alameri", email: "sara@adcb.com", emailStatus: "verified" });
  expect((await db.select().from(institutions)).length).toBe(1);
});

test("Snov.io: background task, limits stated, email found and verified without Apollo", async () => {
  const { token } = await user();
  let polls = 0;
  network((c) => {
    if (c.url.endsWith("/access_token")) return { json: { access_token: "t", expires_in: 3600 } };
    if (c.url.endsWith("/get-balance")) return { json: { data: { balance: "10" } } };
    if (c.url.endsWith("/prospects/start")) return { json: { meta: { task_hash: "taskhash1" } } };
    if (c.url.endsWith("/prospects/result/taskhash1")) return { json: ++polls < 2 ? { status: "in_progress" } : { status: "completed", data: [{ first_name: "Omar", last_name: "Said", position: "CRO", search_emails_start: "https://api.snov.io/v2/domain-search/prospects/search-emails/start/hash_omar" }], meta: { total_count: 1 } } };
    if (c.url.endsWith("/search-emails/start/hash_omar")) return { json: { meta: { task_hash: "taskhash2" } } };
    if (c.url.endsWith("/search-emails/result/taskhash2")) return { json: { status: "completed", data: { emails: [{ email: "omar@bank.ae", smtp_status: "unknown" }] } } };
    if (c.url.endsWith("/email-verification/start")) return { json: { data: { task_hash: "taskhash3" } } };
    if (c.url.includes("/email-verification/result?task_hash=taskhash3")) return { json: { status: "completed", data: [{ email: "omar@bank.ae", result: { smtp_status: "valid" } }] } };
  });
  expect((await api("POST", "/integrations/snov", { token, body: { clientId: "a", clientSecret: "b" } })).status).toBe(200);
  expect((await api("POST", "/discovery/people", { token, body: { provider: "snov" } })).status).toBe(422);
  const s = await api("POST", "/discovery/people", { token, body: { provider: "snov", domain: "bank.ae", country: "UAE" } });
  expect(s.body.notices.join(" ")).toContain("cannot filter by country");
  const { ids: [id] } = (await api("POST", "/discovery/import-people", { token, body: { people: s.body.results } })).body;
  await api("POST", `/prospects/${id}/enrich`, { token, body: { provider: "snov" } });
  expect((await db.select().from(prospects))[0]).toMatchObject({ email: "omar@bank.ae", emailStatus: "risky" });
  expect((await api("POST", `/prospects/${id}/verify`, { token })).body.status).toBe("verified");
});

test("provider failures are explained and never look like results", async () => {
  const { token } = await user();
  vi.stubEnv("APOLLO_API_KEY", "k");
  for (const [status, text] of [[429, "limiting"], [403, "plan"], [500, "trouble"]] as const) {
    network(() => ({ status, json: {} }));
    const r = await api("POST", "/discovery/people", { token, body: { provider: "apollo" } });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.body.error).toContain(text);
    expect(r.body.results).toBeUndefined();
  }
});

test("opt-out needs a valid link and a deliberate action, and cannot be undone by staff", async () => {
  const { token } = await user();
  const p = await person({ email: "x@bank.ae" });
  const t = sign("unsubscribe", "x@bank.ae");
  expect((await api("GET", `/unsubscribe/${t}`)).status).toBe(302);
  expect(await db.select().from(suppressions)).toEqual([]);
  expect((await api("POST", "/unsubscribe/forged.token")).status).toBe(404);
  expect((await api("POST", `/unsubscribe/${t}`)).status).toBe(200);
  expect((await api("DELETE", "/suppressions/x@bank.ae", { token })).status).toBe(409);
  expect((await api("GET", `/prospects/${p.id}`, { token })).body.suppressed).toContain("Opted out");
});

test("Google sign-in rejects a forged state", async () => {
  const { token } = await user();
  const start = await api("GET", "/integrations/google/start", { token });
  expect(start.headers.get("location")).toContain("code_challenge_method=S256");
  const back = await api("GET", "/integrations/google/callback?code=c&state=forged", { token });
  expect(back.headers.get("location")).toContain("expired");
});

test("a meeting is kept when Google Calendar fails, and notes stay private", async () => {
  const { token } = await user();
  await connectGmail();
  const p = await person();
  const body = { title: "Intro", startsAt: "2030-01-01T10:00:00Z", endsAt: "2030-01-01T10:30:00Z", prospectId: p.id, notes: "private", calendar: true, invite: true };
  network(() => ({ status: 500, json: {} }));
  const a = await api("POST", "/meetings", { token, body });
  expect(a.body.warning).toContain("not added to Google Calendar");
  const calls = network(() => ({ json: { id: "e" } }));
  expect((await api("POST", "/meetings", { token, body })).body.warning).toBeNull();
  expect(JSON.stringify(calls[0].body)).not.toContain("private");
  expect(calls[0].body.attendees).toEqual([{ email: p.email }]);
  expect((await db.select().from(prospects).where(eq(prospects.id, p.id)))[0].stage).toBe("meeting");
  expect((await api("POST", "/meetings", { token, body: { ...body, endsAt: body.startsAt } })).status).toBe(422);
});

test("the assistant says it is not connected, and background work needs its secret", async () => {
  const { token } = await user();
  expect((await api("POST", "/ai/chat", { token, body: { message: "hi" } })).body.code).toBe("not_connected");
  expect((await api("POST", "/cron/tick")).status).toBe(404);
  expect((await api("POST", "/cron/tick", { headers: { authorization: "Bearer cron" } })).body.ran).toBe(true);
});
