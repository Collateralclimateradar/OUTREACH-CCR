import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db, emailMessages, followUps, institutions, prospects } from "../db";
import { AppError, notFound } from "../errors";
import { activity } from "../log";
import { blockReason, variables } from "./mail";
import { getSettings } from "./settings";
import { render } from "@/lib/domain";

export function list(status?: string) {
  return db.select({
    id: followUps.id, prospectId: followUps.prospectId, dueAt: followUps.dueAt, status: followUps.status, statusReason: followUps.statusReason, priority: followUps.priority, nextAction: followUps.nextAction,
    subject: followUps.subject, body: followUps.body, approvedAt: followUps.approvedAt, completedAt: followUps.completedAt,
    firstName: prospects.firstName, lastName: prospects.lastName, jobTitle: prospects.jobTitle, email: prospects.email, institution: institutions.name, lastContactedAt: prospects.lastContactedAt,
  }).from(followUps).innerJoin(prospects, eq(prospects.id, followUps.prospectId)).leftJoin(institutions, eq(institutions.id, prospects.institutionId))
    .where(status ? eq(followUps.status, status as "pending") : undefined).orderBy(status === "pending" ? asc(followUps.dueAt) : desc(followUps.dueAt)).limit(500);
}

type Input = { dueAt?: Date; priority?: string; nextAction?: string; subject?: string; body?: string };

/** Fills in what is known. Anything unknown stays visible and blocks approval. */
async function filled<T extends Input>(p: typeof prospects.$inferSelect, v: T): Promise<T> {
  if (![v.subject, v.body].some((t) => t?.includes("{{"))) return v;
  const vars = await variables(p);
  return { ...v, ...(v.subject !== undefined ? { subject: render(v.subject, vars).text } : {}), ...(v.body !== undefined ? { body: render(v.body, vars).text } : {}) };
}

export async function create(v: Input & { prospectId: string; dueAt: Date }, userId: string) {
  const [p] = await db.select().from(prospects).where(eq(prospects.id, v.prospectId));
  if (!p) throw notFound("The prospect");
  const [f] = await db.insert(followUps).values(await filled(p, v)).returning();
  await activity({ prospectId: p.id, institutionId: p.institutionId, userId, type: "follow_up", summary: `Follow-up planned: ${f.nextAction}` });
  return f;
}

async function queued(id: string) {
  const [m] = await db.select().from(emailMessages).where(eq(emailMessages.followUpId, id));
  return m;
}

/** Any edit withdraws approval: what goes out is always the text that was approved. */
export async function update(id: string, v: Input & { status?: "done" | "cancelled" | "pending" }) {
  const [owner] = await db.select({ p: prospects }).from(followUps).innerJoin(prospects, eq(prospects.id, followUps.prospectId)).where(eq(followUps.id, id));
  if (!owner) throw notFound("The follow-up");
  v = await filled(owner.p, v);
  const m = await queued(id);
  if (m && ["sending", "sent", "uncertain"].includes(m.status)) throw new AppError("The email for this follow-up has already gone out.", 409);
  if (m) await db.delete(emailMessages).where(and(eq(emailMessages.id, m.id), sql`${emailMessages.status} in ('queued','cancelled','failed')`));
  const textChanged = v.subject !== undefined || v.body !== undefined || v.dueAt !== undefined;
  const [f] = await db.update(followUps).set({
    ...v, ...(textChanged ? { approvedAt: null, approvedBy: null } : {}),
    ...(v.status === "pending" ? { completedAt: null, statusReason: "", approvedAt: null, approvedBy: null } : v.status ? { completedAt: new Date(), statusReason: v.status === "cancelled" ? "Cancelled by you" : "" } : {}),
    updatedAt: new Date(),
  }).where(eq(followUps.id, id)).returning();
  if (!f) throw notFound("The follow-up");
  if (v.status === "done") await activity({ prospectId: f.prospectId, type: "follow_up", summary: `Follow-up done: ${f.nextAction}` });
  return f;
}

/** Permission to send this exact email automatically on its due date, unless the prospect replies first. */
export async function approve(id: string, userId: string) {
  const [r] = await db.select({ f: followUps, p: prospects }).from(followUps).innerJoin(prospects, eq(prospects.id, followUps.prospectId)).where(eq(followUps.id, id));
  if (!r) throw notFound("The follow-up");
  if (r.f.status !== "pending") throw new AppError("This follow-up is already closed.", 409);
  if (!r.f.subject.trim() || !r.f.body.trim()) throw new AppError("Write a subject and message before approving.", 422);
  const missing = [...render(r.f.subject, {}).missing, ...render(r.f.body, {}).missing];
  if (missing.length) throw new AppError(`Fill in or remove these placeholders first: ${missing.join(", ")}.`, 422);
  const why = await blockReason(r.p);
  if (why) throw new AppError(`This email cannot be sent. ${why}.`, 409);
  const s = await getSettings();
  const body = s.signature && !r.f.body.includes(s.signature) ? `${r.f.body.trimEnd()}\n\n${s.signature}` : r.f.body;
  const [f] = await db.update(followUps).set({ body, approvedAt: new Date(), approvedBy: userId }).where(and(eq(followUps.id, id), eq(followUps.status, "pending"))).returning();
  return f;
}
