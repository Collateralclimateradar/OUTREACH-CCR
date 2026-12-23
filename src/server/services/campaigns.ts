import { and, count, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { campaignRecipients, campaigns, db, emailMessages, institutions, prospects } from "../db";
import { AppError, notFound } from "../errors";
import { activity, audit } from "../log";
import { googleAccount } from "./integrations";
import { blockReason, variables } from "./mail";
import { getSettings } from "./settings";
import { render } from "@/lib/domain";

async function get(id: string) {
  const [c] = await db.select().from(campaigns).where(eq(campaigns.id, id));
  if (!c) throw notFound("The campaign");
  return c;
}

const stat = (s: string) => sql<number>`(select count(*)::int from email_messages m where m.campaign_id = "campaigns"."id" and m.kind = 'campaign' and ${sql.raw(s)})`;
const replied = sql<number>`(select count(*)::int from email_messages m where m.campaign_id = "campaigns"."id" and m.kind = 'campaign' and m.status = 'sent'
  and exists (select 1 from email_messages r where r.prospect_id = m.prospect_id and r.direction = 'in' and r.status = 'received' and not r.auto_reply and r.sent_at > m.sent_at))`;

const columns = {
  id: campaigns.id, name: campaigns.name, status: campaigns.status, subject: campaigns.subject, body: campaigns.body, followUpDays: campaigns.followUpDays,
  scheduledAt: campaigns.scheduledAt, approvedAt: campaigns.approvedAt, completedAt: campaigns.completedAt, createdAt: campaigns.createdAt,
  recipients: sql<number>`(select count(*)::int from campaign_recipients r where r.campaign_id = "campaigns"."id")`,
  queued: stat("m.status in ('queued','sending')"), sent: stat("m.status in ('sent','bounced')"), failed: stat("m.status in ('failed','uncertain')"),
  bounced: stat("m.status = 'bounced'"), cancelled: stat("m.status = 'cancelled'"), replied,
};

export const list = () => db.select(columns).from(campaigns).orderBy(desc(campaigns.createdAt));

export async function detail(id: string) {
  const [c] = await db.select(columns).from(campaigns).where(eq(campaigns.id, id));
  if (!c) throw notFound("The campaign");
  const recipients = await db.select({
    id: prospects.id, firstName: prospects.firstName, lastName: prospects.lastName, email: prospects.email, emailStatus: prospects.emailStatus, jobTitle: prospects.jobTitle,
    institution: institutions.name, messageId: emailMessages.id, status: emailMessages.status, error: emailMessages.error, sentAt: emailMessages.sentAt,
  }).from(campaignRecipients).innerJoin(prospects, eq(prospects.id, campaignRecipients.prospectId)).leftJoin(institutions, eq(institutions.id, prospects.institutionId))
    .leftJoin(emailMessages, and(eq(emailMessages.campaignId, id), eq(emailMessages.prospectId, prospects.id), eq(emailMessages.kind, "campaign")))
    .where(eq(campaignRecipients.campaignId, id)).orderBy(prospects.firstName);
  return { ...c, recipientList: recipients };
}

type Draft = { name?: string; subject?: string; body?: string; followUpDays?: number | null; recipientIds?: string[] };

export async function save(id: string | null, v: Draft, userId: string) {
  const { recipientIds, ...fields } = v;
  return db.transaction(async (tx) => {
    let cid = id;
    if (cid) {
      const [c] = await tx.select().from(campaigns).where(eq(campaigns.id, cid)).for("update");
      if (!c) throw notFound("The campaign");
      if (c.status !== "draft") throw new AppError("Only drafts can be edited. Duplicate this campaign to change it.", 409, "not_draft");
      if (Object.keys(fields).length) await tx.update(campaigns).set(fields).where(eq(campaigns.id, cid));
    } else {
      const [c] = await tx.insert(campaigns).values({ ...fields, name: v.name ?? "Untitled campaign", createdBy: userId }).returning();
      cid = c.id;
    }
    if (recipientIds) {
      await tx.delete(campaignRecipients).where(eq(campaignRecipients.campaignId, cid));
      const ids = [...new Set(recipientIds)];
      if (ids.length) await tx.insert(campaignRecipients).values(ids.map((prospectId) => ({ campaignId: cid!, prospectId })));
    }
    return { id: cid };
  });
}

/** Exactly what would be sent to each person, and who would be left out and why. */
export async function preview(id: string) {
  const c = await get(id);
  const people = await db.select({ p: prospects }).from(campaignRecipients).innerJoin(prospects, eq(prospects.id, campaignRecipients.prospectId))
    .where(eq(campaignRecipients.campaignId, id)).orderBy(prospects.firstName);
  const s = await getSettings();
  const recent = new Set((await db.select({ id: emailMessages.prospectId }).from(emailMessages)
    .where(and(eq(emailMessages.direction, "out"), eq(emailMessages.status, "sent"), gt(emailMessages.sentAt, new Date(Date.now() - 14 * 864e5))))).map((r) => r.id));
  const emails = [];
  for (const { p } of people) {
    const vars = await variables(p);
    const subject = render(c.subject, vars), body = render(c.body, vars);
    const missing = [...new Set([...subject.missing, ...body.missing])];
    const signature = s.signature && !body.text.includes(s.signature) ? `\n\n${s.signature}` : "";
    const problem = (await blockReason(p)) ?? (missing.length ? `Missing: ${missing.join(", ").replaceAll("_", " ")}` : null);
    emails.push({
      prospectId: p.id, name: `${p.firstName} ${p.lastName}`.trim(), email: p.email, emailStatus: p.emailStatus, subject: subject.text, body: body.text.trimEnd() + signature,
      problem, recentlyContacted: recent.has(p.id),
    });
  }
  return { emails, ready: emails.filter((e) => !e.problem).length, blocked: emails.filter((e) => e.problem).length };
}

/** Approval. Writes the exact text to be sent, once per person, and only for the number of people confirmed. */
export async function launch(id: string, v: { confirmCount: number; scheduledAt?: Date }, userId: string) {
  if (!(await googleAccount())) throw new AppError("Gmail is not connected. Connect it in Settings before launching.", 409, "not_connected");
  const c = await get(id);
  if (c.status !== "draft") throw new AppError("This campaign has already been launched.", 409, "already_launched");
  if (!c.subject.trim() || !c.body.trim()) throw new AppError("Add a subject and a message before launching.", 422);
  const p = await preview(id);
  const ready = p.emails.filter((e) => !e.problem);
  if (!ready.length) throw new AppError("None of the recipients can be emailed. Check the reasons in the preview.", 422);
  if (ready.length !== v.confirmCount) throw new AppError(`The recipient list changed. ${ready.length} people would now be emailed. Review and confirm again.`, 409, "count_changed");
  const start = v.scheduledAt && v.scheduledAt > new Date() ? v.scheduledAt : null;
  await db.transaction(async (tx) => {
    const [locked] = await tx.update(campaigns).set({ status: start ? "scheduled" : "active", scheduledAt: start ?? new Date(), approvedBy: userId, approvedAt: new Date() })
      .where(and(eq(campaigns.id, id), eq(campaigns.status, "draft"))).returning();
    if (!locked) throw new AppError("This campaign has already been launched.", 409, "already_launched");
    await tx.insert(emailMessages).values(ready.map((e) => ({
      prospectId: e.prospectId, campaignId: id, kind: "campaign" as const, direction: "out" as const, status: "queued" as const,
      subject: e.subject, body: e.body, toEmail: e.email!, scheduledAt: start ?? new Date(), approvedBy: userId,
    }))).onConflictDoNothing();
    await audit({ userId, action: "campaign.launched", entity: "campaign", entityId: id, meta: { recipients: ready.length, scheduledAt: start?.toISOString() ?? null } }, tx);
    await activity({ userId, type: "campaign", summary: `Campaign ${start ? "scheduled" : "launched"}: ${c.name} (${ready.length} recipients)` }, tx);
  });
  return detail(id);
}

const moves = { pause: { from: ["active", "scheduled"], to: "paused" }, cancel: { from: ["active", "scheduled", "paused"], to: "cancelled" } } as const;

export async function control(id: string, action: "pause" | "resume" | "cancel", userId: string) {
  const c = await get(id);
  await db.transaction(async (tx) => {
    const from = action === "resume" ? ["paused" as const] : [...moves[action].from];
    const to = action === "resume" ? (c.scheduledAt && c.scheduledAt > new Date() ? "scheduled" as const : "active" as const) : moves[action].to;
    const [r] = await tx.update(campaigns).set({ status: to }).where(and(eq(campaigns.id, id), inArray(campaigns.status, from))).returning();
    if (!r) throw new AppError(`A campaign that is ${c.status} cannot be ${action === "cancel" ? "cancelled" : `${action}d`}.`, 409);
    if (action === "cancel") await tx.update(emailMessages).set({ status: "cancelled", error: "Campaign cancelled" })
      .where(and(eq(emailMessages.campaignId, id), eq(emailMessages.kind, "campaign"), eq(emailMessages.status, "queued")));
    await audit({ userId, action: `campaign.${action}`, entity: "campaign", entityId: id }, tx);
  });
  return detail(id);
}

export async function duplicate(id: string, userId: string) {
  const c = await get(id);
  const ids = await db.select({ id: campaignRecipients.prospectId }).from(campaignRecipients).where(eq(campaignRecipients.campaignId, id));
  return save(null, { name: `${c.name} (copy)`, subject: c.subject, body: c.body, followUpDays: c.followUpDays, recipientIds: ids.map((r) => r.id) }, userId);
}

export async function remove(id: string) {
  const [r] = await db.delete(campaigns).where(and(eq(campaigns.id, id), eq(campaigns.status, "draft"))).returning();
  if (!r) throw new AppError("Only drafts can be deleted, so that sending history is kept.", 409);
}

export async function cancelMessage(id: string) {
  const [m] = await db.update(emailMessages).set({ status: "cancelled", error: "Cancelled by you" }).where(and(eq(emailMessages.id, id), eq(emailMessages.status, "queued"))).returning();
  if (!m) throw new AppError("This email is no longer waiting to be sent.", 409);
  if (m.followUpId) await db.execute(sql`update follow_ups set status = 'cancelled', status_reason = 'Cancelled by you', completed_at = now() where id = ${m.followUpId}`);
}

export async function advance() {
  await db.update(campaigns).set({ status: "active" }).where(and(eq(campaigns.status, "scheduled"), sql`${campaigns.scheduledAt} <= now()`));
  await db.update(campaigns).set({ status: "completed", completedAt: new Date() }).where(and(eq(campaigns.status, "active"),
    sql`not exists (select 1 from email_messages m where m.campaign_id = "campaigns"."id" and m.kind = 'campaign' and m.status in ('queued','sending'))`));
}
export const activeCount = async () => (await db.select({ n: count() }).from(campaigns).where(inArray(campaigns.status, ["active", "scheduled"])))[0].n;
