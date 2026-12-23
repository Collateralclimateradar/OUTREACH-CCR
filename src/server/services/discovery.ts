import { eq } from "drizzle-orm";
import { sign } from "../crypto";
import { db, institutions, prospects } from "../db";
import { AppError, notFound } from "../errors";
import { activity } from "../log";
import * as apollo from "../providers/apollo";
import * as snov from "../providers/snov";
import type { PeopleSearch } from "../providers/types";
import { mergePerson, saveProspect } from "./crm";
import { appUrl, credentials, isConfigured } from "./integrations";
import { domainOf } from "@/lib/domain";

type Which = "apollo" | "snov";

export async function searchPeople(provider: Which, q: PeopleSearch, resume?: string) {
  const domain = q.domain ? domainOf(q.domain) : null;
  if (q.domain && !domain) throw new AppError("Enter the domain in the form bank.com.", 422);
  const query = { ...q, domain: domain ?? undefined };
  if (!query.domain && q.institution) {
    const rows = await db.select().from(institutions);
    query.domain = rows.find((r) => r.name.toLowerCase() === q.institution!.toLowerCase())?.domain ?? undefined;
  }
  return provider === "apollo" ? apollo.searchPeople(await credentials("apollo"), query) : snov.searchPeople(await credentials("snov"), query, resume);
}
export const searchCompanies = async (q: { name?: string; country?: string; keyword?: string; page: number }) => apollo.searchCompanies(await credentials("apollo"), q);

async function load(id: string) {
  const [r] = await db.select({ p: prospects, domain: institutions.domain }).from(prospects).leftJoin(institutions, eq(institutions.id, prospects.institutionId)).where(eq(prospects.id, id));
  if (!r) throw notFound("The prospect");
  return r;
}

/** Looks up business contact details. Returns a plain statement of what was and was not found. */
export async function enrich(id: string, provider: Which, wantPhone: boolean, userId: string) {
  const { p, domain } = await load(id);
  let message: string;
  if (provider === "apollo") {
    const url = appUrl();
    if (wantPhone && !url.startsWith("https://")) throw new AppError("Apollo delivers phone numbers to a public HTTPS address. This works once the app is deployed.", 409);
    const r = await apollo.enrichPerson(await credentials("apollo"), {
      externalId: p.externalIds.apollo, firstName: p.firstName, lastName: p.lastName, email: p.email, domain: domain ?? undefined,
      phoneWebhook: wantPhone ? `${url}/api/webhooks/apollo/${sign("apollo-phone", p.id)}` : undefined,
    });
    if (!r) message = "Apollo found no match for this person.";
    else {
      await mergePerson(p, r);
      message = r.email ? (p.email && p.email !== r.email ? `Apollo suggests ${r.email}. Your existing address was kept.` : "Contact details updated from Apollo.") : "Apollo matched this person but has no business email for them.";
      if (wantPhone) message += " Apollo will send the phone number separately if it has one.";
    }
  } else {
    const r = await snov.findEmail(await credentials("snov"), { hash: p.externalIds.snov, firstName: p.firstName, lastName: p.lastName, domain: domain ?? undefined });
    if (!r) message = "Snov.io found no email for this person.";
    else if (p.email && p.email !== r.email) message = `Snov.io suggests ${r.email}. Your existing address was kept.`;
    else {
      await saveProspect(id, { email: r.email, emailStatus: r.status, emailCheckedAt: new Date() }, userId);
      message = "Email found with Snov.io.";
    }
  }
  await activity({ prospectId: id, institutionId: p.institutionId, userId, type: "enriched", summary: message });
  return { message };
}

export async function verify(id: string, userId: string) {
  const { p } = await load(id);
  if (!p.email) throw new AppError("This prospect has no email to verify.", 422);
  if (!(await isConfigured("snov"))) throw new AppError("Email verification uses Snov.io. Connect it in Settings.", 409, "not_connected");
  const status = await snov.verifyEmail(await credentials("snov"), p.email);
  await saveProspect(id, { emailStatus: status, emailCheckedAt: new Date() }, userId);
  const message = { verified: "Snov.io verified this address.", invalid: "This address does not accept email.", risky: "Snov.io could not confirm this address either way.", unverified: "Not verified." }[status];
  await activity({ prospectId: id, institutionId: p.institutionId, userId, type: "verified", summary: message });
  return { status, message };
}

export async function addToSnovList(id: string, listId: string, userId: string) {
  const { p, domain } = await load(id);
  if (!p.email) throw new AppError("Snov.io lists need an email address. Enrich this prospect first.", 422);
  const inst = p.institutionId ? await db.query.institutions.findFirst({ where: (t, o) => o.eq(t.id, p.institutionId!) }) : null;
  await snov.addToList(await credentials("snov"), listId, { email: p.email, firstName: p.firstName, lastName: p.lastName, position: p.jobTitle, companyName: inst?.name ?? "", companySite: domain ? `https://${domain}` : "" });
  await activity({ prospectId: id, institutionId: p.institutionId, userId, type: "exported", summary: "Added to a Snov.io list" });
}
export const snovLists = async () => snov.lists(await credentials("snov"));
