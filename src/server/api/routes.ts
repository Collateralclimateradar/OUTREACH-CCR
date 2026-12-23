import { and, count, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import * as auth from "../auth";
import { hashPassword, safeEqual, unsign } from "../crypto";
import { auditLogs, db, notifications, prospects, sessions, suppressions, templates, users } from "../db";
import { AppError, notFound } from "../errors";
import { activity, audit } from "../log";
import { phoneFromWebhook } from "../providers/apollo";
import * as ai from "../services/ai";
import * as analytics from "../services/analytics";
import * as campaigns from "../services/campaigns";
import * as crm from "../services/crm";
import * as discovery from "../services/discovery";
import * as followUps from "../services/followups";
import * as integrations from "../services/integrations";
import * as mail from "../services/mail";
import * as meetings from "../services/meetings";
import { getSettings, saveSettings } from "../services/settings";
import { ensureTemplates, listTemplates } from "../services/templates";
import { tick } from "../services/worker";
import { cookie, route } from "./router";
import { EMAIL_STATUSES, INSTITUTION_TYPES, parseCsv, PRIORITIES, RELATIONSHIPS, stageIds } from "@/lib/domain";

const str = (max = 300) => z.string().trim().max(max);
const need = (label: string, max = 300) => z.string().trim().min(1, `${label} is required.`).max(max);
const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address."));
const password = z.string().min(12, "Use at least 12 characters.").max(200);
const date = z.iso.datetime({ offset: true, message: "Choose a valid date and time." }).transform((s) => new Date(s));
const url = str(500).refine((s) => !s || /^https?:\/\/[^\s]+$/i.test(s), "Enter a full link starting with https://");
const website = str(500).transform((s) => (s && !/^https?:\/\//i.test(s) ? `https://${s}` : s)).pipe(url);
const withCookie = (body: unknown, ...cookies: string[]) => {
  const h = new Headers({ "Cache-Control": "no-store" });
  cookies.forEach((c) => h.append("Set-Cookie", c));
  return Response.json(body, { headers: h });
};
const get = (q: URLSearchParams, k: string) => q.get(k)?.trim() || undefined;
const pageOf = (q: URLSearchParams) => Math.max(1, Math.min(500, Math.trunc(Number(q.get("page"))) || 1));

// Health, setup and sign-in
route("GET /health", { access: "public" }, async () => { await db.execute(sql`select 1`); return { status: "ok" }; });
route("GET /auth/state", { access: "public" }, async () => ({ needsSetup: await auth.needsSetup(), setupTokenRequired: !!process.env.SETUP_TOKEN || process.env.NODE_ENV === "production" }));
route("POST /auth/setup", { access: "public", body: z.object({ name: need("Name"), email, password, setupToken: z.string().max(500).optional() }) }, async ({ body, ip }) => {
  await auth.rateLimit(`setup:${ip}`, 10, 900);
  const u = await auth.setupOwner(body);
  await ensureTemplates();
  await audit({ userId: u.id, action: "account.created", ip });
  return withCookie({ ok: true }, auth.sessionCookie(await auth.createSession(u.id)));
});
route("POST /auth/login", { access: "public", body: z.object({ email, password: z.string().max(200) }) }, async ({ body, ip }) => {
  await auth.rateLimit(`login:${ip}:${body.email}`, 8, 900);
  await auth.rateLimit(`login:${body.email}`, 30, 900);
  const u = await auth.login(body.email, body.password);
  await audit({ userId: u.id, action: "session.started", ip });
  return withCookie({ ok: true }, auth.sessionCookie(await auth.createSession(u.id)));
});
route("POST /auth/logout", {}, async ({ token }) => { await auth.endSession(token); return withCookie({ ok: true }, auth.clearCookie()); });
route("POST /auth/password", { body: z.object({ current: z.string().max(200), next: password }) }, async ({ body, user, token, ip }) => {
  await auth.rateLimit(`password:${user.id}`, 8, 900);
  await auth.changePassword(user.id, body.current, body.next, token);
  await audit({ userId: user.id, action: "password.changed", ip });
});

// Team
route("GET /users", { access: "owner" }, () => db.select({ id: users.id, email: users.email, name: users.name, role: users.role, active: users.active, createdAt: users.createdAt }).from(users).orderBy(users.createdAt));
route("POST /users", { access: "owner", body: z.object({ name: need("Name"), email, password, role: z.enum(["owner", "member"]).default("member") }) }, async ({ body, user, ip }) => {
  const { password: pw, ...v } = body;
  const [u] = await db.insert(users).values({ ...v, passwordHash: await hashPassword(pw) }).onConflictDoNothing().returning();
  if (!u) throw new AppError("Someone already uses this email.", 409, "duplicate");
  await audit({ userId: user.id, action: "user.added", entity: "user", entityId: u.id, meta: { role: u.role }, ip });
  return { id: u.id };
});
route("PATCH /users/:id", { access: "owner", body: z.object({ active: z.boolean().optional(), role: z.enum(["owner", "member"]).optional() }) }, async ({ body, params, user, ip }) => {
  if (params.id === user.id) throw new AppError("You cannot change your own access.", 409);
  if (!Object.keys(body).length) return;
  const [u] = await db.update(users).set(body).where(eq(users.id, params.id)).returning();
  if (!u) throw notFound("The user");
  if (body.active === false) await db.delete(sessions).where(eq(sessions.userId, u.id));
  await audit({ userId: user.id, action: "user.updated", entity: "user", entityId: u.id, meta: body, ip });
});

// Overview
route("GET /me", {}, async ({ user }) => {
  const [{ n }] = await db.select({ n: count() }).from(notifications).where(isNull(notifications.readAt));
  return { user, unread: n, gmail: await integrations.googleAccount() };
});
route("GET /dashboard", {}, async () => ({ ...(await analytics.dashboard()), briefing: await ai.savedBriefing(), aiReady: await integrations.isConfigured("ai") }));
route("GET /analytics", {}, ({ query }) => analytics.report(z.coerce.number().pipe(z.union([z.literal(7), z.literal(30), z.literal(90), z.literal(365)])).catch(30).parse(query.get("days"))));
route("GET /search", {}, async ({ query }) => { const q = get(query, "q"); return q ? crm.search(q.slice(0, 100)) : { prospects: [], institutions: [], campaigns: [] }; });
route("GET /notifications", {}, () => db.select().from(notifications).orderBy(desc(notifications.createdAt)).limit(50));
route("POST /notifications/read", {}, async () => { await db.update(notifications).set({ readAt: new Date() }).where(isNull(notifications.readAt)); });

// Institutions
const institution = z.object({
  name: need("Name"), country: str(), website, type: z.enum(INSTITUTION_TYPES), headquarters: str(), departments: z.array(need("Department")).max(50), phone: str(60), notes: str(20000), relationship: z.enum(RELATIONSHIPS),
});
route("GET /institutions", {}, ({ query: q }) => crm.listInstitutions({ q: get(q, "q"), country: get(q, "country"), type: get(q, "type"), relationship: get(q, "relationship"), archived: q.get("archived") === "true" }));
route("POST /institutions", { body: institution.partial().required({ name: true }) }, ({ body, user }) => crm.saveInstitution(null, body, user.id));
route("POST /institutions/import-uae", {}, () => crm.importUae());
const csv = z.object({ csv: z.string().min(1, "Choose a file with at least one row.") });
const rowsOf = (text: string) => {
  const rows = parseCsv(text);
  if (!rows.length) throw new AppError("The file has no rows below the header.", 422);
  if (rows.length > 5000) throw new AppError("Import up to 5,000 rows at a time.", 422);
  return rows;
};
route("POST /institutions/import", { body: csv }, async ({ body, user, ip }) => {
  const rows = rowsOf(body.csv);
  if (!("name" in rows[0]) && !("bank" in rows[0])) throw new AppError("The file needs a column called name.", 422);
  const r = await crm.importInstitutions(rows.map((x) => ({
    name: x.name || x.bank, country: x.country ?? "", website: website.safeParse(x.website ?? "").data ?? "", headquarters: x.headquarters || x.city || "",
    type: INSTITUTION_TYPES.find((t) => t.toLowerCase() === x.type?.toLowerCase()) ?? "Commercial bank", phone: x.phone ?? "", notes: x.notes ?? "",
  })), "csv");
  await audit({ userId: user.id, action: "institutions.imported", meta: { added: r.added }, ip });
  return r;
});
route("GET /institutions/:id", {}, ({ params }) => crm.institutionDetail(params.id));
route("PATCH /institutions/:id", { body: institution.partial().extend({ archived: z.boolean().optional() }) }, async ({ params, body, user, ip }) => {
  const { archived, ...v } = body;
  if (archived !== undefined) await audit({ userId: user.id, action: archived ? "institution.archived" : "institution.restored", entity: "institution", entityId: params.id, ip });
  return crm.saveInstitution(params.id, { ...v, ...(archived === undefined ? {} : { archivedAt: archived ? new Date() : null }) }, user.id);
});

// Prospects
const prospect = z.object({
  institutionId: z.uuid().nullable(), firstName: need("First name"), lastName: str(), email: z.union([email, z.literal("").transform(() => null), z.null()]), phone: str(60), jobTitle: str(), department: str(), seniority: str(60), country: str(),
  linkedinUrl: url, stage: z.enum(stageIds), priority: z.enum(PRIORITIES), context: str(2000), notes: str(20000),
});
route("GET /prospects", {}, ({ query: q }) => crm.listProspects({
  q: get(q, "q"), country: get(q, "country"), institutionId: z.uuid().safeParse(get(q, "institutionId")).data, title: get(q, "title"), department: get(q, "department"), seniority: get(q, "seniority"), stage: get(q, "stage"),
  priority: get(q, "priority"), emailStatus: z.enum(EMAIL_STATUSES).safeParse(get(q, "emailStatus")).data, contact: get(q, "contact"), archived: q.get("archived") === "true", page: pageOf(q), limit: Math.max(1, Number(q.get("limit")) || 50),
}));
route("POST /prospects", { body: prospect.partial().required({ firstName: true }) }, ({ body, user }) => crm.saveProspect(null, body, user.id));
route("POST /prospects/import", { body: csv }, async ({ body, user, ip }) => {
  const r = await crm.importProspects(rowsOf(body.csv), user.id);
  await audit({ userId: user.id, action: "prospects.imported", meta: { added: r.added }, ip });
  return r;
});
route("GET /prospects/:id", {}, ({ params }) => crm.prospectDetail(params.id));
route("PATCH /prospects/:id", { body: prospect.partial().extend({ archived: z.boolean().optional() }) }, async ({ params, body, user, ip }) => {
  const { archived, ...v } = body;
  if (archived !== undefined) await audit({ userId: user.id, action: archived ? "prospect.archived" : "prospect.restored", entity: "prospect", entityId: params.id, ip });
  return crm.saveProspect(params.id, { ...v, ...(archived === undefined ? {} : { archivedAt: archived ? new Date() : null }) }, user.id);
});
route("POST /prospects/:id/note", { body: z.object({ text: need("Note", 5000) }) }, async ({ params, body, user }) => {
  const p = await crm.prospectDetail(params.id);
  await activity({ prospectId: p.id, institutionId: p.institutionId, userId: user.id, type: "note", summary: body.text });
});
route("POST /prospects/:id/enrich", { body: z.object({ provider: z.enum(["apollo", "snov"]), phone: z.boolean().default(false) }) }, ({ params, body, user }) => discovery.enrich(params.id, body.provider, body.phone, user.id));
route("POST /prospects/:id/verify", {}, ({ params, user }) => discovery.verify(params.id, user.id));
route("POST /prospects/:id/snov-list", { body: z.object({ listId: need("List") }) }, ({ params, body, user }) => discovery.addToSnovList(params.id, body.listId, user.id));
route("POST /prospects/:id/send", { body: z.object({ subject: need("Subject", 500), body: need("Message", 20000), clientKey: z.uuid(), confirm: z.literal(true, "Confirm that you want to send this email.") }) }, async ({ params, body, user, ip }) => {
  const m = await mail.sendDirect({ prospectId: params.id, subject: body.subject, body: body.body, clientKey: body.clientKey, userId: user.id });
  await audit({ userId: user.id, action: "email.sent_directly", entity: "email", entityId: m.id, meta: { status: m.status }, ip });
  return { status: m.status, error: m.error };
});

// Discovery
const words = z.array(need("Title", 120)).max(25);
route("POST /discovery/people", {
  body: z.object({ provider: z.enum(["apollo", "snov"]), titles: words.default([]), seniorities: z.array(str(40)).max(10).default([]), department: str().optional(), country: str().optional(), institution: str().optional(), domain: str().optional(), emailStatus: z.enum(["verified", "unverified", "likely to engage", "unavailable"]).optional(), page: z.number().int().min(1).max(500).default(1), resume: str().optional() }),
}, ({ body: { provider, resume, ...q } }) => discovery.searchPeople(provider, q, resume));
route("POST /discovery/companies", { body: z.object({ name: str().optional(), country: str().optional(), keyword: str().optional(), page: z.number().int().min(1).max(500).default(1) }) }, ({ body }) => discovery.searchCompanies(body));
const person = z.object({
  provider: z.enum(["apollo", "snov"]), externalId: str(), firstName: str(), lastName: str(), lastNameHidden: z.boolean(), jobTitle: str(), department: str(), seniority: str(), country: str(),
  linkedinUrl: url.catch(""), email: email.nullable().catch(null), emailStatus: z.enum(EMAIL_STATUSES), hasEmail: z.boolean().nullable(), hasPhone: z.boolean().nullable(), phone: str(60),
  institution: z.object({ name: str(), domain: str(), website: url.catch(""), country: str() }),
});
route("POST /discovery/import-people", { body: z.object({ people: z.array(person).min(1).max(100) }) }, async ({ body, user }) => {
  const out = [];
  for (const p of body.people) out.push(await crm.importPerson(p, user.id));
  return { created: out.filter((o) => o.created).length, merged: out.filter((o) => !o.created).length, ids: out.map((o) => o.id) };
});
route("POST /discovery/import-company", { body: z.object({ provider: z.literal("apollo"), externalId: str(), name: str(), domain: str(), website: url.catch(""), country: str(), headquarters: str(), phone: str(60) }) }, ({ body }) => crm.importCompany(body));
route("GET /discovery/snov-lists", {}, () => discovery.snovLists());

// Templates
const template = z.object({ name: need("Name"), kind: z.enum(["outreach", "follow_up"]), subject: need("Subject", 500), body: need("Message", 20000) });
route("GET /templates", {}, async () => { await ensureTemplates(); return listTemplates(); });
route("POST /templates", { body: template }, async ({ body }) => (await db.insert(templates).values(body).returning())[0]);
route("PATCH /templates/:id", { body: template.partial() }, async ({ params, body }) => {
  const [t] = await db.update(templates).set({ ...body, updatedAt: new Date() }).where(eq(templates.id, params.id)).returning();
  if (!t) throw notFound("The template");
  return t;
});
route("DELETE /templates/:id", {}, async ({ params }) => {
  const [t] = await db.select().from(templates).where(eq(templates.id, params.id));
  if (t?.key) throw new AppError("Built-in templates can be edited but not deleted.", 409);
  await db.delete(templates).where(and(eq(templates.id, params.id), isNull(templates.key)));
});

// Campaigns
const campaign = z.object({ name: need("Name"), subject: str(500), body: str(20000), followUpDays: z.number().int().min(1).max(90).nullable(), recipientIds: z.array(z.uuid()).max(2000) }).partial();
route("GET /campaigns", {}, () => campaigns.list());
route("POST /campaigns", { body: campaign }, ({ body, user }) => campaigns.save(null, body, user.id));
route("GET /campaigns/:id", {}, ({ params }) => campaigns.detail(params.id));
route("PATCH /campaigns/:id", { body: campaign }, ({ params, body, user }) => campaigns.save(params.id, body, user.id));
route("DELETE /campaigns/:id", {}, ({ params }) => campaigns.remove(params.id));
route("GET /campaigns/:id/preview", {}, ({ params }) => campaigns.preview(params.id));
route("POST /campaigns/:id/launch", { body: z.object({ confirmCount: z.number().int().min(1), scheduledAt: date.optional() }) }, ({ params, body, user }) => campaigns.launch(params.id, body, user.id));
route("POST /campaigns/:id/duplicate", {}, ({ params, user }) => campaigns.duplicate(params.id, user.id));
route("POST /campaigns/:id/analysis", {}, ({ params }) => ai.campaignAnalysis(params.id));
for (const a of ["pause", "resume", "cancel"] as const) route(`POST /campaigns/:id/${a}`, {}, ({ params, user }) => campaigns.control(params.id, a, user.id));

// Messages
route("GET /conversations", {}, ({ query: q }) => mail.conversations({ q: get(q, "q"), repliesOnly: q.get("replies") === "true" }));
route("POST /messages/:id/cancel", {}, ({ params }) => campaigns.cancelMessage(params.id));
route("POST /messages/:id/resolve", { body: z.object({ outcome: z.enum(["sent", "retry"]) }) }, async ({ params, body, user, ip }) => {
  const m = await mail.resolveUncertain(params.id, body.outcome);
  await audit({ userId: user.id, action: `email.resolved_${body.outcome}`, entity: "email", entityId: params.id, ip });
  return { status: m.status, error: m.error };
});
route("POST /inbox/sync", {}, async () => ({ stored: await mail.syncInbox() }));

// Follow-ups
const followUp = z.object({ dueAt: date, priority: z.enum(PRIORITIES), nextAction: need("Next action"), subject: str(500), body: str(20000) });
route("GET /follow-ups", {}, ({ query }) => followUps.list(z.enum(["pending", "done", "cancelled"]).safeParse(query.get("status")).data));
route("POST /follow-ups", { body: followUp.partial().required({ dueAt: true }).extend({ prospectId: z.uuid("Choose a prospect.") }) }, ({ body, user }) => followUps.create(body, user.id));
route("PATCH /follow-ups/:id", { body: followUp.partial().extend({ status: z.enum(["pending", "done", "cancelled"]).optional() }) }, ({ params, body }) => followUps.update(params.id, body));
route("POST /follow-ups/:id/approve", {}, async ({ params, user, ip }) => {
  const f = await followUps.approve(params.id, user.id);
  await audit({ userId: user.id, action: "follow_up.approved", entity: "follow_up", entityId: params.id, ip });
  return f;
});

// Meetings
const meeting = z.object({ title: need("Title"), startsAt: date, endsAt: date, location: str(500), status: z.enum(["scheduled", "completed", "cancelled", "no_show"]), notes: str(20000), followUpActions: str(5000), prospectId: z.uuid().nullable(), institutionId: z.uuid().nullable() });
route("GET /meetings", {}, () => meetings.list());
route("POST /meetings", { body: meeting.partial().required({ title: true, startsAt: true, endsAt: true }).extend({ calendar: z.boolean().default(false), invite: z.boolean().default(false) }) },
  ({ body: { calendar, invite, ...v }, user }) => meetings.create(v, { calendar, invite }, user.id));
route("PATCH /meetings/:id", { body: meeting.partial().extend({ notifyGuests: z.boolean().default(false) }) }, ({ params, body: { notifyGuests, ...v }, user }) => meetings.update(params.id, v, notifyGuests, user.id));
route("POST /meetings/:id/briefing", {}, ({ params }) => ai.meetingBrief(params.id));

// Assistant
route("GET /ai/chat", {}, ({ user }) => ai.history(user.id));
route("POST /ai/chat", { body: z.object({ message: need("Message", 8000) }) }, async ({ body, user }) => { await auth.rateLimit(`ai:${user.id}`, 60, 3600); return ai.chat(user.id, body.message); });
route("DELETE /ai/chat", {}, async ({ user }) => { await ai.clearHistory(user.id); });
route("POST /ai/draft", { body: z.object({ kind: z.enum(["outreach", "follow_up", "reply", "campaign"]), prospectId: z.uuid().optional(), instructions: str(2000).optional() }) }, async ({ body, user }) => { await auth.rateLimit(`ai:${user.id}`, 60, 3600); return ai.draftEmail(body); });
route("POST /ai/insight", { body: z.object({ prospectId: z.uuid(), kind: z.enum(["analysis", "summary", "next_action"]) }) }, async ({ body, user }) => { await auth.rateLimit(`ai:${user.id}`, 60, 3600); return ai.insight(body.prospectId, body.kind); });
route("POST /ai/briefing", {}, () => ai.dailyBriefing());

// Settings
route("GET /settings", {}, () => getSettings());
route("PATCH /settings", {
  access: "owner", body: z.object({
    senderName: str(120), senderTitle: str(200), signature: str(2000), postalAddress: str(500), dailyLimit: z.number().int().min(1).max(500), secondsBetween: z.number().int().min(10).max(3600),
    timezone: str(60).refine((t) => { try { new Intl.DateTimeFormat("en", { timeZone: t }); return true; } catch { return false; } }, "Enter a time zone such as Asia/Dubai."),
  }).partial(),
}, async ({ body, user, ip }) => { await audit({ userId: user.id, action: "settings.updated", meta: { fields: Object.keys(body) }, ip }); return saveSettings(body); });
route("GET /suppressions", {}, () => db.select().from(suppressions).orderBy(desc(suppressions.createdAt)).limit(1000));
route("POST /suppressions", { body: z.object({ email, reason: str().default("Added by you") }) }, async ({ body, user, ip }) => {
  await mail.suppress(body.email, body.reason || "Added by you");
  await audit({ userId: user.id, action: "suppression.added", meta: { email: body.email }, ip });
});
route("DELETE /suppressions/:email", { access: "owner" }, async ({ params, user, ip }) => {
  const [s] = await db.select().from(suppressions).where(eq(suppressions.email, params.email));
  if (s?.reason === UNSUBSCRIBED) throw new AppError("This person opted out themselves, so they stay on the list.", 409);
  await db.delete(suppressions).where(and(eq(suppressions.email, params.email), ne(suppressions.reason, UNSUBSCRIBED)));
  await audit({ userId: user.id, action: "suppression.removed", meta: { email: params.email }, ip });
});
route("GET /audit", { access: "owner" }, () => db.select({ id: auditLogs.id, action: auditLogs.action, entity: auditLogs.entity, meta: auditLogs.meta, ip: auditLogs.ip, createdAt: auditLogs.createdAt, user: users.name })
  .from(auditLogs).leftJoin(users, eq(users.id, auditLogs.userId)).orderBy(desc(auditLogs.createdAt)).limit(200));

// Integrations
const key = need("Key", 500);
const connected = (p: string, userId: string, ip: string) => audit({ userId, action: "integration.connected", entity: "integration", entityId: p, ip });
route("GET /integrations", {}, () => integrations.statuses());
route("POST /integrations/apollo", { access: "owner", body: z.object({ apiKey: key }) }, async ({ body, user, ip }) => { await integrations.connectKeys("apollo", body); await connected("apollo", user.id, ip); });
route("POST /integrations/snov", { access: "owner", body: z.object({ clientId: key, clientSecret: key }) }, async ({ body, user, ip }) => { await integrations.connectKeys("snov", body); await connected("snov", user.id, ip); });
route("POST /integrations/ai", { access: "owner", body: z.object({ apiKey: key, model: str(100).optional() }) }, async ({ body, user, ip }) => {
  await integrations.connectKeys("ai", { apiKey: body.apiKey }, { model: body.model || integrations.DEFAULT_MODEL });
  await connected("ai", user.id, ip);
});
const provider = z.enum(["apollo", "snov", "google", "ai"]);
route("POST /integrations/:provider/test", { access: "owner" }, ({ params }) => integrations.retest(provider.parse(params.provider)));
route("DELETE /integrations/:provider", { access: "owner" }, async ({ params, user, ip }) => {
  await integrations.disconnect(provider.parse(params.provider));
  await audit({ userId: user.id, action: "integration.disconnected", entity: "integration", entityId: params.provider, ip });
});

const OAUTH = "ccr_oauth";
const oauthCookie = (v: string, age: number) => `${OAUTH}=${v}; Path=/api/integrations/google; HttpOnly; SameSite=Lax; Max-Age=${age}${integrations.appUrl().startsWith("https") ? "; Secure" : ""}`;
const redirect = (to: string, ...cookies: string[]) => {
  const h = new Headers({ Location: to });
  cookies.forEach((c) => h.append("Set-Cookie", c));
  return new Response(null, { status: 302, headers: h });
};
route("GET /integrations/google/start", { access: "owner" }, async () => {
  const s = integrations.startGoogle();
  return redirect(s.url, oauthCookie(`${s.state}.${s.verifier}`, 600));
});
route("GET /integrations/google/callback", { access: "owner" }, async ({ req, query, user, ip }) => {
  const [state, verifier] = (cookie(req, OAUTH) ?? "").split(".");
  const back = (m: string) => redirect(`${integrations.appUrl()}/settings?google=${encodeURIComponent(m)}`, oauthCookie("", 0));
  if (query.get("error")) return back("Google access was not granted.");
  if (!state || !verifier || !safeEqual(state, query.get("state") ?? "")) return back("The connection attempt expired. Try again.");
  try {
    await integrations.finishGoogle(query.get("code") ?? "", verifier);
    await connected("google", user.id, ip);
    return back("connected");
  } catch (e) {
    return back(e instanceof AppError ? e.message : "Google could not be connected. Try again.");
  }
});

// Called from outside, each with its own proof
const UNSUBSCRIBED = "Opted out by email link";
route("POST /unsubscribe/:token", { access: "public" }, async ({ params }) => {
  const address = unsign("unsubscribe", params.token);
  if (!address) throw new AppError("This link is not valid.", 404, "not_found");
  await mail.suppress(address, UNSUBSCRIBED);
  // A person who opts out themselves outranks an earlier manual entry.
  await db.update(suppressions).set({ reason: UNSUBSCRIBED }).where(eq(suppressions.email, address));
});
// Opening the link never opts anyone out: mail scanners open links too.
route("GET /unsubscribe/:token", { access: "public" }, async ({ params }) => redirect(`${integrations.appUrl()}/u/${encodeURIComponent(params.token)}`));
route("POST /webhooks/apollo/:token", { access: "public", body: z.unknown() }, async ({ params, body }) => {
  const id = unsign("apollo-phone", params.token);
  if (!id) throw new AppError("Not found.", 404, "not_found");
  const phone = phoneFromWebhook(body);
  if (phone) {
    await db.update(prospects).set({ phone: phone.slice(0, 60) }).where(and(eq(prospects.id, id), eq(prospects.phone, "")));
    await activity({ prospectId: id, type: "enriched", summary: "Apollo delivered a phone number" });
  }
});
route("POST /cron/tick", { access: "public" }, async ({ req }) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || !safeEqual(`Bearer ${secret}`, req.headers.get("authorization") ?? "")) throw new AppError("Not found.", 404, "not_found");
  return tick();
});
