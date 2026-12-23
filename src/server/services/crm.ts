import { and, asc, desc, eq, gte, ilike, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { activities, campaignRecipients, campaigns, db, emailMessages, followUps, institutions, meetings, prospects, suppressions } from "../db";
import { AppError, notFound } from "../errors";
import { activity } from "../log";
import type { CompanyRecord, PersonRecord } from "../providers/types";
import { stopAutomation } from "./mail";
import { UAE_BANKS } from "./uae-banks";
import { domainOf, stageLabel } from "@/lib/domain";

type InstitutionInput = Partial<Omit<typeof institutions.$inferInsert, "id" | "createdAt" | "updatedAt" | "domain">>;
type ProspectInput = Partial<Omit<typeof prospects.$inferInsert, "id" | "createdAt" | "updatedAt">>;

export const isUnique = (e: unknown): boolean => {
  const c = e as { code?: string; cause?: { code?: string } };
  return c?.code === "23505" || c?.cause?.code === "23505";
};
const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

export async function listInstitutions(f: { q?: string; country?: string; type?: string; relationship?: string; archived?: boolean }) {
  return db.select({
    id: institutions.id, name: institutions.name, country: institutions.country, website: institutions.website, domain: institutions.domain, type: institutions.type,
    headquarters: institutions.headquarters, relationship: institutions.relationship, archivedAt: institutions.archivedAt,
    contacts: sql<number>`(select count(*)::int from prospects p where p.institution_id = "institutions"."id" and p.archived_at is null)`,
    lastContactedAt: sql<string | null>`(select max(p.last_contacted_at) from prospects p where p.institution_id = "institutions"."id")`,
  }).from(institutions).where(and(
    f.archived ? isNotNull(institutions.archivedAt) : isNull(institutions.archivedAt),
    f.q ? or(ilike(institutions.name, like(f.q)), ilike(institutions.domain, like(f.q)), ilike(institutions.headquarters, like(f.q))) : undefined,
    f.country ? ilike(institutions.country, like(f.country)) : undefined, f.type ? eq(institutions.type, f.type) : undefined,
    f.relationship ? eq(institutions.relationship, f.relationship) : undefined,
  )).orderBy(asc(institutions.name)).limit(1000);
}

export async function institutionDetail(id: string) {
  const [i] = await db.select().from(institutions).where(eq(institutions.id, id));
  if (!i) throw notFound("The institution");
  const [people, meets, camps, history] = await Promise.all([
    db.select().from(prospects).where(and(eq(prospects.institutionId, id), isNull(prospects.archivedAt))).orderBy(asc(prospects.firstName)),
    db.select().from(meetings).where(or(eq(meetings.institutionId, id), sql`${meetings.prospectId} in (select id from prospects where institution_id = ${id})`)).orderBy(desc(meetings.startsAt)),
    db.selectDistinct({ id: campaigns.id, name: campaigns.name, status: campaigns.status }).from(campaigns).innerJoin(campaignRecipients, eq(campaignRecipients.campaignId, campaigns.id))
      .innerJoin(prospects, eq(prospects.id, campaignRecipients.prospectId)).where(eq(prospects.institutionId, id)),
    db.select({ id: activities.id, type: activities.type, summary: activities.summary, createdAt: activities.createdAt, prospectId: activities.prospectId, firstName: prospects.firstName, lastName: prospects.lastName })
      .from(activities).leftJoin(prospects, eq(prospects.id, activities.prospectId)).where(or(eq(activities.institutionId, id), eq(prospects.institutionId, id))).orderBy(desc(activities.createdAt)).limit(100),
  ]);
  return { ...i, prospects: people, meetings: meets, campaigns: camps, activities: history };
}

export async function saveInstitution(id: string | null, v: InstitutionInput, userId: string | null) {
  const values = { ...v, ...(v.website !== undefined ? { domain: domainOf(v.website) } : {}) };
  try {
    const [r] = id
      ? await db.update(institutions).set({ ...values, updatedAt: new Date() }).where(eq(institutions.id, id)).returning()
      : await db.insert(institutions).values({ ...values, name: v.name! }).returning();
    if (!r) throw notFound("The institution");
    if (!id) await activity({ institutionId: r.id, userId, type: "created", summary: `${r.name} added to the directory` });
    return r;
  } catch (e) {
    if (isUnique(e)) throw new AppError("An institution with this website already exists.", 409, "duplicate");
    throw e;
  }
}

export async function importInstitutions(rows: InstitutionInput[], source: string) {
  let added = 0;
  const skipped: string[] = [];
  for (const r of rows) {
    const name = r.name?.trim();
    if (!name) { skipped.push("(row without a name)"); continue; }
    const domain = domainOf(r.website ?? "");
    const [same] = await db.select({ id: institutions.id }).from(institutions).where(or(sql`lower(${institutions.name}) = ${name.toLowerCase()}`, domain ? eq(institutions.domain, domain) : undefined)).limit(1);
    if (same) { skipped.push(name); continue; }
    await db.insert(institutions).values({ ...r, name, domain, source });
    added++;
  }
  return { added, skipped };
}
export const importUae = () => importInstitutions(UAE_BANKS.map((b) => ({ ...b, country: "United Arab Emirates" })), "uae-directory");

export async function institutionFor(v: { name: string; domain: string; website: string; country: string }, source: string): Promise<string | null> {
  const domain = domainOf(v.domain || v.website);
  if (!domain && !v.name) return null;
  const [hit] = await db.select().from(institutions).where(or(domain ? eq(institutions.domain, domain) : undefined, v.name ? sql`lower(${institutions.name}) = ${v.name.toLowerCase()}` : undefined)).limit(1);
  if (hit) return hit.id;
  const [r] = await db.insert(institutions).values({ name: v.name || domain!, domain, website: v.website || (domain ? `https://${domain}` : ""), country: v.country, source }).onConflictDoNothing().returning();
  return r?.id ?? null;
}

export async function importCompany(c: CompanyRecord) {
  const id = await institutionFor(c, "apollo");
  if (!id) throw new AppError("This company has no name or website, so it cannot be saved.", 422);
  await db.update(institutions).set({
    externalIds: sql`${institutions.externalIds} || ${JSON.stringify({ apollo: c.externalId })}::jsonb`,
    headquarters: sql`coalesce(nullif(${institutions.headquarters}, ''), ${c.headquarters})`, phone: sql`coalesce(nullif(${institutions.phone}, ''), ${c.phone})`,
  }).where(eq(institutions.id, id));
  return { id };
}

export type ProspectFilter = { q?: string; country?: string; institutionId?: string; title?: string; department?: string; seniority?: string; stage?: string; priority?: string; emailStatus?: string; contact?: string; archived?: boolean; page?: number; limit?: number };

export async function listProspects(f: ProspectFilter) {
  const limit = Math.min(f.limit ?? 50, 500);
  const where = and(
    f.archived ? isNotNull(prospects.archivedAt) : isNull(prospects.archivedAt),
    f.q ? or(sql`${prospects.firstName} || ' ' || ${prospects.lastName} ilike ${like(f.q)}`, ilike(prospects.email, like(f.q)), ilike(prospects.jobTitle, like(f.q)), ilike(institutions.name, like(f.q))) : undefined,
    f.country ? ilike(prospects.country, like(f.country)) : undefined, f.institutionId ? eq(prospects.institutionId, f.institutionId) : undefined,
    f.title ? ilike(prospects.jobTitle, like(f.title)) : undefined, f.department ? ilike(prospects.department, like(f.department)) : undefined,
    f.seniority ? eq(prospects.seniority, f.seniority) : undefined, f.stage ? eq(prospects.stage, f.stage) : undefined, f.priority ? eq(prospects.priority, f.priority) : undefined,
    f.emailStatus ? and(isNotNull(prospects.email), eq(prospects.emailStatus, f.emailStatus as "verified")) : undefined,
    f.contact === "email" ? isNotNull(prospects.email) : f.contact === "phone" ? sql`${prospects.phone} <> ''` : f.contact === "none" ? and(isNull(prospects.email), eq(prospects.phone, "")) : undefined,
  );
  const base = db.select({
    id: prospects.id, firstName: prospects.firstName, lastName: prospects.lastName, email: prospects.email, emailStatus: prospects.emailStatus, phone: prospects.phone, jobTitle: prospects.jobTitle,
    department: prospects.department, seniority: prospects.seniority, country: prospects.country, stage: prospects.stage, priority: prospects.priority, source: prospects.source,
    lastContactedAt: prospects.lastContactedAt, repliedAt: prospects.repliedAt, institutionId: prospects.institutionId, institution: institutions.name, archivedAt: prospects.archivedAt,
  }).from(prospects).leftJoin(institutions, eq(institutions.id, prospects.institutionId));
  const [rows, [{ n }]] = await Promise.all([
    base.where(where).orderBy(desc(prospects.createdAt), asc(prospects.id)).limit(limit).offset(((f.page ?? 1) - 1) * limit),
    db.select({ n: sql<number>`count(*)::int` }).from(prospects).leftJoin(institutions, eq(institutions.id, prospects.institutionId)).where(where),
  ]);
  return { rows, total: n, page: f.page ?? 1, pageSize: limit };
}

export async function prospectDetail(id: string) {
  const [r] = await db.select({ p: prospects, institution: institutions }).from(prospects).leftJoin(institutions, eq(institutions.id, prospects.institutionId)).where(eq(prospects.id, id));
  if (!r) throw notFound("The prospect");
  const [messages, follow, meets, acts, sup] = await Promise.all([
    db.select().from(emailMessages).where(eq(emailMessages.prospectId, id)).orderBy(sql`coalesce(${emailMessages.sentAt}, ${emailMessages.scheduledAt}) desc`).limit(200),
    db.select().from(followUps).where(eq(followUps.prospectId, id)).orderBy(desc(followUps.dueAt)),
    db.select().from(meetings).where(eq(meetings.prospectId, id)).orderBy(desc(meetings.startsAt)),
    db.select().from(activities).where(eq(activities.prospectId, id)).orderBy(desc(activities.createdAt)).limit(200),
    r.p.email ? db.select().from(suppressions).where(eq(suppressions.email, r.p.email)) : [],
  ]);
  return { ...r.p, institution: r.institution, messages, followUps: follow, meetings: meets, activities: acts, suppressed: sup[0]?.reason ?? null };
}

export async function saveProspect(id: string | null, v: ProspectInput, userId: string | null) {
  const values: ProspectInput = { ...v };
  if (values.email !== undefined) values.email = values.email?.trim().toLowerCase() || null;
  try {
    if (!id) {
      const [r] = await db.insert(prospects).values({ ...values, firstName: v.firstName! }).returning();
      await activity({ prospectId: r.id, institutionId: r.institutionId, userId, type: "created", summary: `${r.firstName} ${r.lastName}`.trim() + " added as a prospect" });
      return r;
    }
    const [old] = await db.select().from(prospects).where(eq(prospects.id, id));
    if (!old) throw notFound("The prospect");
    if (values.email !== undefined && values.email !== old.email && values.emailStatus === undefined) Object.assign(values, { emailStatus: "unverified", emailCheckedAt: null });
    const [r] = await db.update(prospects).set({ ...values, updatedAt: new Date() }).where(eq(prospects.id, id)).returning();
    if (v.stage && v.stage !== old.stage) await activity({ prospectId: id, institutionId: r.institutionId, userId, type: "stage", summary: `Moved from ${stageLabel(old.stage)} to ${stageLabel(v.stage)}` });
    if (v.archivedAt) await stopAutomation(id, "Prospect archived");
    return r;
  } catch (e) {
    if (isUnique(e)) throw new AppError("A prospect with this email already exists.", 409, "duplicate");
    throw e;
  }
}

export async function importProspects(rows: Record<string, string>[], userId: string) {
  let added = 0;
  const skipped: string[] = [];
  for (const r of rows) {
    const [first, ...rest] = (r.first_name || r.name || r.full_name || "").split(" ");
    const firstName = r.first_name || first;
    const email = (r.email ?? "").trim().toLowerCase();
    const label = email || firstName || "(empty row)";
    if (!firstName || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) { skipped.push(`${label}: missing name or invalid email`); continue; }
    const name = r.institution || r.bank || r.company || "";
    const institutionId = name || r.website ? await institutionFor({ name, domain: "", website: r.website ?? "", country: r.country ?? "" }, "csv") : null;
    try {
      await saveProspect(null, {
        firstName, lastName: r.last_name || (r.first_name ? "" : rest.join(" ")), email: email || null, phone: r.phone ?? "", jobTitle: r.job_title || r.title || r.position || "",
        department: r.department ?? "", country: r.country ?? "", linkedinUrl: /^https?:\/\//.test(r.linkedin ?? "") ? r.linkedin : "", institutionId, source: "csv",
      }, userId);
      added++;
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      skipped.push(`${label}: already exists`);
    }
  }
  return { added, skipped };
}

/** Saves a discovered person into the single contact record, merging with an existing one. Never overwrites what you typed. */
export async function importPerson(r: PersonRecord, userId: string) {
  const institutionId = await institutionFor(r.institution, r.provider);
  const ext = sql`${prospects.externalIds}->>${r.provider}`;
  const [hit] = await db.select().from(prospects).where(or(r.externalId ? eq(ext, r.externalId) : undefined, r.email ? eq(prospects.email, r.email) : undefined)).limit(1);
  const externalIds = r.externalId ? { [r.provider]: r.externalId } : {};
  if (!hit) {
    const p = await saveProspect(null, {
      firstName: r.firstName || "Unknown", lastName: r.lastName, email: r.email, emailStatus: r.emailStatus, emailCheckedAt: r.emailStatus === "unverified" ? null : new Date(), phone: r.phone,
      jobTitle: r.jobTitle, department: r.department, seniority: r.seniority, country: r.country, linkedinUrl: r.linkedinUrl, institutionId, source: r.provider, externalIds,
    }, userId);
    return { id: p.id, created: true };
  }
  await mergePerson(hit, r, institutionId);
  return { id: hit.id, created: false };
}

export async function mergePerson(p: typeof prospects.$inferSelect, r: PersonRecord, institutionId?: string | null) {
  const useEmail = !!r.email && (!p.email || p.email === r.email);
  const masked = /\*/.test(p.lastName);
  await saveProspect(p.id, {
    lastName: (!p.lastName || masked) && r.lastName && !r.lastNameHidden ? r.lastName : p.lastName,
    jobTitle: p.jobTitle || r.jobTitle, department: p.department || r.department, seniority: p.seniority || r.seniority, country: p.country || r.country,
    linkedinUrl: p.linkedinUrl || r.linkedinUrl, phone: p.phone || r.phone, institutionId: p.institutionId ?? institutionId ?? null,
    externalIds: { ...p.externalIds, ...(r.externalId ? { [r.provider]: r.externalId } : {}) },
    ...(useEmail ? { email: r.email, ...(r.emailStatus !== "unverified" ? { emailStatus: r.emailStatus, emailCheckedAt: new Date() } : {}) } : {}),
  }, null);
}

export async function search(q: string) {
  const [people, banks, camps] = await Promise.all([
    listProspects({ q, limit: 6 }),
    db.select({ id: institutions.id, name: institutions.name }).from(institutions).where(and(isNull(institutions.archivedAt), ilike(institutions.name, like(q)))).limit(6),
    db.select({ id: campaigns.id, name: campaigns.name }).from(campaigns).where(ilike(campaigns.name, like(q))).limit(5),
  ]);
  return { prospects: people.rows.map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}`.trim(), detail: [p.jobTitle, p.institution].filter(Boolean).join(", ") })), institutions: banks, campaigns: camps };
}
export const recentActivity = (since: Date) => db.select().from(activities).where(gte(activities.createdAt, since)).orderBy(desc(activities.createdAt));
