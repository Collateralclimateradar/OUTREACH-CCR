import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { eq } from "drizzle-orm";
import { campaigns, db, emailMessages, followUps, prospects } from "@/server/db";
import { claimNext, ingest, releaseStale, syncInbox } from "@/server/services/mail";
import { saveSettings, setValue } from "@/server/services/settings";
import { tick } from "@/server/services/worker";
import { ACCOUNT, api, connectGmail, gmail, mime, person, reset, sends, user } from "./helpers";

let token: string;
beforeEach(async () => { await reset(); token = (await user()).token; await connectGmail(); });
afterEach(() => vi.unstubAllGlobals());

async function campaign(ids: string[], v: object = {}) {
  const r = await api("POST", "/campaigns", { token, body: { name: "C", subject: "Hello {{first_name}}", body: "Dear {{first_name}}", recipientIds: ids, ...v } });
  return r.body.id as string;
}
const launch = (id: string, confirmCount: number, extra = {}) => api("POST", `/campaigns/${id}/launch`, { token, body: { confirmCount, ...extra } });
const messages = () => db.select().from(emailMessages);
const inbound = (from: string, v: object = {}) => ({ id: `in-${Math.random()}`, threadId: "other", from, to: [ACCOUNT], subject: "Re: Hello", body: "Interested", rfcId: "<r@x>", date: new Date(), headers: {}, ...v });

test("a campaign sends once per person, personalised, with an opt-out", async () => {
  const a = await person({ firstName: "Sara" }), b = await person({ firstName: "Omar" });
  const calls = gmail();
  const id = await campaign([a.id, b.id], { followUpDays: 5 });
  expect(sends(calls)).toHaveLength(0);
  expect((await launch(id, 2)).status).toBe(200);
  await tick(); await tick();
  const out = sends(calls).map(mime);
  expect(out).toHaveLength(2);
  expect(out.map((m) => m.body).join()).toMatch(/Dear Sara[\s\S]*opt out[\s\S]*Dear Omar|Dear Omar[\s\S]*opt out[\s\S]*Dear Sara/);
  expect(out[0].head).toContain(`<${ACCOUNT}>`);
  expect(out[0].head).toContain("List-Unsubscribe-Post");
  const d = (await api("GET", `/campaigns/${id}`, { token })).body;
  expect(d).toMatchObject({ status: "completed", sent: 2, queued: 0 });
  const f = await db.select().from(followUps);
  expect(f).toHaveLength(2);
  expect(f.every((x) => x.approvedAt === null)).toBe(true);
});

test("launching twice, even at the same moment, creates one set of emails", async () => {
  const p = await person();
  gmail();
  const id = await campaign([p.id]);
  const r = await Promise.all([launch(id, 1), launch(id, 1), launch(id, 1)]);
  expect(r.map((x) => x.status).sort()).toEqual([200, 409, 409]);
  expect(await messages()).toHaveLength(1);
});

test("two workers never claim the same email", async () => {
  const ids = [];
  for (let i = 0; i < 6; i++) ids.push((await person()).id);
  await launch(await campaign(ids), 6);
  const claimed = (await Promise.all(Array.from({ length: 12 }, () => claimNext()))).filter(Boolean).map((m) => m!.id);
  expect(new Set(claimed).size).toBe(claimed.length);
  expect(claimed).toHaveLength(6);
});

test("launch needs the exact confirmed count and leaves out people who must not be emailed", async () => {
  const ok = await person(), invalid = await person({ emailStatus: "invalid" }), none = await person({ email: null }), opted = await person();
  await api("POST", "/suppressions", { token, body: { email: opted.email } });
  const id = await campaign([ok.id, invalid.id, none.id, opted.id]);
  expect((await api("GET", `/campaigns/${id}/preview`, { token })).body).toMatchObject({ ready: 1, blocked: 3 });
  expect((await launch(id, 4)).body.code).toBe("count_changed");
  expect((await launch(id, 1)).status).toBe(200);
  expect((await messages()).map((m) => m.prospectId)).toEqual([ok.id]);
});

test("missing personalisation blocks that person", async () => {
  const p = await person();
  const id = await campaign([p.id], { body: "About {{institution}}" });
  expect((await api("GET", `/campaigns/${id}/preview`, { token })).body.emails[0].problem).toBe("Missing: institution");
  expect((await launch(id, 1)).status).toBe(422);
});

test("an unclear failure is never retried automatically", async () => {
  const p = await person();
  const calls = gmail((c) => (c.url.includes("/messages/send") ? "network-error" : undefined));
  await launch(await campaign([p.id]), 1);
  await tick(); await tick();
  expect(sends(calls)).toHaveLength(1);
  const [m] = await messages();
  expect(m.status).toBe("uncertain");
  // Gmail turns out to have accepted it: the next sync settles the question.
  expect(await ingest({ ...inbound(ACCOUNT), to: [p.email!], subject: m.subject, id: "real", threadId: "T" }, ACCOUNT)).toBe(true);
  const all = await messages();
  expect(all).toHaveLength(1);
  expect(all[0]).toMatchObject({ status: "sent", gmailMessageId: "real" });
});

test("a crash while sending ends as uncertain, not as a second email", async () => {
  await launch(await campaign([(await person()).id]), 1);
  const m = (await claimNext())!;
  await db.update(emailMessages).set({ claimedAt: new Date(Date.now() - 10 * 60000) }).where(eq(emailMessages.id, m.id));
  await releaseStale();
  expect((await messages())[0].status).toBe("uncertain");
  expect(await claimNext()).toBeNull();
});

test("rate limits put the email back in the queue for later", async () => {
  gmail((c) => (c.url.includes("/messages/send") ? { status: 429, json: {}, headers: { "retry-after": "600" } } : undefined));
  await launch(await campaign([(await person()).id]), 1);
  await tick();
  const [m] = await messages();
  expect(m.status).toBe("queued");
  expect(m.scheduledAt.getTime()).toBeGreaterThan(Date.now() + 500e3);
});

test("expired access is refreshed; revoked access holds sending", async () => {
  await reset(); token = (await user()).token; await connectGmail(Date.now() - 1000);
  let calls = gmail((c) => (c.url.includes("oauth2.googleapis.com/token") ? { json: { access_token: "new", expires_in: 3600 } } : undefined));
  await launch(await campaign([(await person()).id]), 1);
  await tick();
  expect(sends(calls)[0].headers.Authorization).toBe("Bearer new");
  calls = gmail((c) => (c.url.includes("/token") ? { status: 400, json: { error: "invalid_grant" } } : c.url.includes("/send") ? { status: 401, json: {} } : undefined));
  await launch(await campaign([(await person()).id]), 1);
  await tick();
  expect((await messages()).filter((m) => m.status === "queued")).toHaveLength(1);
  expect((await api("GET", "/integrations", { token })).body.google.status).toBe("error");
});

test("pause stops sending, resume continues, cancel is final", async () => {
  const calls = gmail();
  const id = await campaign([(await person()).id, (await person()).id]);
  await launch(id, 2);
  await api("POST", `/campaigns/${id}/pause`, { token });
  await tick();
  expect(sends(calls)).toHaveLength(0);
  await api("POST", `/campaigns/${id}/resume`, { token });
  await api("POST", `/campaigns/${id}/cancel`, { token });
  await tick();
  expect(sends(calls)).toHaveLength(0);
  expect((await api("POST", `/campaigns/${id}/resume`, { token })).status).toBe(409);
});

test("scheduled campaigns wait for their time; the daily limit holds", async () => {
  const calls = gmail();
  const id = await campaign([(await person()).id]);
  await launch(id, 1, { scheduledAt: new Date(Date.now() + 3600e3).toISOString() });
  await tick();
  expect(sends(calls)).toHaveLength(0);
  await db.update(campaigns).set({ scheduledAt: new Date(Date.now() - 1000) });
  await db.update(emailMessages).set({ scheduledAt: new Date(Date.now() - 1000) });
  await saveSettings({ dailyLimit: 1 });
  await launch(await campaign([(await person()).id]), 1);
  await tick(); await tick();
  expect(sends(calls)).toHaveLength(1);
});

test("a reply cancels queued emails and follow-ups, and moves the prospect forward", async () => {
  const p = await person();
  const calls = gmail();
  await launch(await campaign([p.id], { followUpDays: 3 }), 1);
  await tick();
  const [f] = await db.select().from(followUps);
  await db.update(followUps).set({ dueAt: new Date() }).where(eq(followUps.id, f.id));
  expect((await api("POST", `/follow-ups/${f.id}/approve`, { token })).status).toBe(200);
  await ingest(inbound(p.email!), ACCOUNT);
  await tick();
  expect(sends(calls)).toHaveLength(1);
  expect((await db.select().from(followUps))[0]).toMatchObject({ status: "cancelled", statusReason: "Prospect replied" });
  expect((await db.select().from(prospects))[0].stage).toBe("replied");
});

test("an out-of-office message is not a reply", async () => {
  const p = await person();
  gmail();
  await launch(await campaign([p.id], { followUpDays: 3 }), 1);
  await tick();
  await ingest(inbound(p.email!, { headers: { "auto-submitted": "auto-replied" } }), ACCOUNT);
  expect((await db.select().from(followUps))[0].status).toBe("pending");
  expect((await db.select().from(prospects))[0].repliedAt).toBeNull();
});

test("approved follow-ups go out in the same thread; unapproved or edited ones do not", async () => {
  const p = await person();
  const calls = gmail();
  await launch(await campaign([p.id], { followUpDays: 3 }), 1);
  await tick();
  const [f] = await db.select().from(followUps);
  const due = { dueAt: new Date(Date.now() - 1000).toISOString() };
  await api("PATCH", `/follow-ups/${f.id}`, { token, body: due });
  await tick();
  expect(sends(calls)).toHaveLength(1);
  await api("POST", `/follow-ups/${f.id}/approve`, { token });
  await api("PATCH", `/follow-ups/${f.id}`, { token, body: { body: "Changed" } });
  await tick();
  expect(sends(calls)).toHaveLength(1);
  await api("POST", `/follow-ups/${f.id}/approve`, { token });
  await tick(); await tick();
  expect(sends(calls)).toHaveLength(2);
  const [first] = (await messages()).filter((m) => m.kind === "campaign");
  expect(sends(calls)[1].body.threadId).toBe(first.gmailThreadId);
  expect(mime(sends(calls)[1]).head).toContain("In-Reply-To: <sent@gmail>");
  expect((await db.select().from(followUps))[0].status).toBe("done");
});

test("nothing automated is sent when the inbox cannot be checked", async () => {
  const calls = gmail((c) => (c.url.includes("/messages?") ? { status: 500, json: {} } : undefined));
  await launch(await campaign([(await person()).id]), 1);
  await setValue("gmail_synced_at", 0);
  expect((await tick()).syncError).toBeTruthy();
  expect(sends(calls)).toHaveLength(0);
});

test("a bounce marks the address invalid", async () => {
  const p = await person();
  gmail();
  await launch(await campaign([p.id]), 1);
  await tick();
  const [m] = await messages();
  await ingest(inbound("mailer-daemon@googlemail.com", { threadId: m.gmailThreadId, subject: "Delivery Status Notification (Failure)" }), ACCOUNT);
  expect((await messages())[0].status).toBe("bounced");
  expect((await db.select().from(prospects))[0].emailStatus).toBe("invalid");
});

test("sync stores prospects' mail only, and once", async () => {
  const p = await person({ email: "sara@bank.ae" });
  const msg = (id: string, from: string) => ({ json: { id, threadId: `th-${id}`, internalDate: String(Date.now()), payload: { mimeType: "text/plain", body: { data: Buffer.from("Hello").toString("base64url") }, headers: [{ name: "From", value: from }, { name: "To", value: ACCOUNT }, { name: "Subject", value: "S" }] } } });
  const calls = gmail((c) => {
    if (c.url.includes("/messages?")) return { json: { messages: [{ id: "m1", threadId: "a" }, { id: "m2", threadId: "b" }] } };
    if (c.url.includes("/messages/m1")) return msg("m1", "Sara <sara@bank.ae>");
    if (c.url.includes("/messages/m2")) return msg("m2", "friend@home.com");
  });
  expect(await syncInbox()).toBe(1);
  expect(await syncInbox()).toBe(0);
  expect((await messages()).map((m) => m.prospectId)).toEqual([p.id]);
  expect(calls.some((c) => c.url.includes("m2?format=full"))).toBe(false);
});

test("a direct email needs confirmation, and a double click sends one", async () => {
  const p = await person();
  const calls = gmail();
  const body = { subject: "Hi", body: "Text", clientKey: crypto.randomUUID() };
  expect((await api("POST", `/prospects/${p.id}/send`, { token, body })).status).toBe(422);
  expect((await api("POST", `/prospects/${p.id}/send`, { token, body: { ...body, body: "Dear {{first_name}}", confirm: true } })).status).toBe(422);
  await Promise.all([1, 2, 3].map(() => api("POST", `/prospects/${p.id}/send`, { token, body: { ...body, confirm: true } })));
  expect(sends(calls)).toHaveLength(1);
});

test("dashboard and analytics match the records", async () => {
  const empty = (await api("GET", "/dashboard", { token })).body.totals;
  expect(Object.values(empty).every((v) => v === 0)).toBe(true);
  const a = await person({ emailStatus: "verified" }), b = await person();
  gmail();
  await launch(await campaign([a.id, b.id]), 2);
  await tick();
  await ingest(inbound(a.email!, { date: new Date(Date.now() + 1000) }), ACCOUNT);
  const d = (await api("GET", "/dashboard", { token })).body;
  expect(d.totals).toMatchObject({ prospects: 2, verified: 1, sent: 2, replies: 1, attention: 1 });
  expect(d.attention[0]).toMatchObject({ id: a.id, reason: "Waiting for your answer" });
  expect(d.campaigns[0]).toMatchObject({ sent: 2, replied: 1 });
  const r = (await api("GET", "/analytics?days=30", { token })).body;
  expect(r.conversion).toMatchObject({ contacted: 2, replied: 1, met: 0 });
  expect(r.daily).toHaveLength(30);
});

test("placeholders in a follow-up are filled in when it is saved, so it can be approved", async () => {
  const { token } = await user();
  const p = await person({ firstName: "Mona" });
  const made = await api("POST", "/follow-ups", { token, body: { prospectId: p.id, dueAt: new Date(Date.now() + 864e5).toISOString(), subject: "For {{first_name}}", body: "Dear {{first_name}}, {{sender_name}}. {{context}}" } });
  expect(made.body.subject).toBe("For Mona");
  // Unknown details stay visible, and still block approval.
  expect(made.body.body).toBe("Dear Mona, Founder. {{context}}");
  expect((await api("POST", `/follow-ups/${made.body.id}/approve`, { token })).status).toBe(422);
  const edited = await api("PATCH", `/follow-ups/${made.body.id}`, { token, body: { body: "Hello {{first_name}}" } });
  expect(edited.body.body).toBe("Hello Mona");
  expect((await api("POST", `/follow-ups/${made.body.id}/approve`, { token })).status).toBe(200);
});
