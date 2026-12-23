import { call } from "./http";
import type { CompanyRecord, EmailStatus, PeopleSearch, PersonRecord, SearchResult } from "./types";

const BASE = "https://api.apollo.io/api/v1";
const PER_PAGE = 25;
export type ApolloCreds = { apiKey: string };

const post = (c: ApolloCreds, path: string, json: unknown) =>
  call("Apollo", `${BASE}${path}`, { method: "POST", headers: { "X-Api-Key": c.apiKey, "Cache-Control": "no-cache" }, json });

export function mapEmailStatus(s: unknown): EmailStatus {
  switch (String(s ?? "").toLowerCase()) {
    case "verified": return "verified";
    case "extrapolated": case "guessed": case "likely to engage": case "catch_all": return "risky";
    case "invalid": case "bounced": return "invalid";
    default: return "unverified";
  }
}
const domainOf = (u?: string | null) => (u ?? "").replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0].toLowerCase();
/** Apollo returns a placeholder address when an email is locked. That is not a contact detail. */
const realEmail = (e: unknown) => (typeof e === "string" && e.includes("@") && !/email_not_unlocked|domain\.com$/i.test(e) ? e.toLowerCase() : null);

export function mapPerson(p: any): PersonRecord {
  const org = p.organization ?? p.account ?? {};
  const email = realEmail(p.email);
  const phones: any[] = p.phone_numbers ?? p.contact?.phone_numbers ?? [];
  return {
    provider: "apollo", externalId: String(p.id ?? ""),
    firstName: p.first_name ?? "", lastName: p.last_name ?? p.last_name_obfuscated ?? "",
    lastNameHidden: !p.last_name && !!p.last_name_obfuscated,
    jobTitle: p.title ?? "", department: String(p.departments?.[0] ?? "").replace(/^master_/, "").replaceAll("_", " "),
    seniority: p.seniority ?? "", country: p.country ?? "", linkedinUrl: p.linkedin_url ?? "",
    email, emailStatus: email ? mapEmailStatus(p.email_status) : "unverified",
    hasEmail: email ? true : (p.has_email ?? null),
    hasPhone: phones.length ? true : p.has_direct_phone === undefined ? null : p.has_direct_phone === true || p.has_direct_phone === "Yes",
    phone: phones[0]?.sanitized_number ?? phones[0]?.raw_number ?? "",
    institution: { name: org.name ?? "", domain: org.primary_domain ?? domainOf(org.website_url), website: org.website_url ?? "", country: org.country ?? "" },
  };
}

export async function searchPeople(c: ApolloCreds, q: PeopleSearch): Promise<SearchResult<PersonRecord>> {
  const notices = ["Apollo search does not reveal emails, phone numbers or full surnames. Enrich a contact to request them; this uses Apollo credits."];
  if (q.department) notices.push("Apollo has no department filter here. The department was added as a keyword.");
  const keywords = [q.department, q.domain ? "" : q.institution].filter(Boolean).join(" ");
  const d = await post(c, "/mixed_people/api_search", {
    page: q.page, per_page: PER_PAGE,
    ...(q.titles.length ? { person_titles: q.titles } : {}),
    ...(q.seniorities.length ? { person_seniorities: q.seniorities } : {}),
    ...(q.country ? { organization_locations: [q.country] } : {}),
    ...(q.domain ? { q_organization_domains_list: [q.domain] } : {}),
    ...(q.emailStatus ? { contact_email_status: [q.emailStatus] } : {}),
    ...(keywords ? { q_keywords: keywords } : {}),
  });
  const total = d.total_entries ?? d.pagination?.total_entries ?? null;
  const results = (d.people ?? []).map(mapPerson);
  return { results, total, page: q.page, hasMore: total === null ? results.length === PER_PAGE : q.page * PER_PAGE < total, notices };
}

export async function searchCompanies(c: ApolloCreds, q: { name?: string; country?: string; keyword?: string; page: number }): Promise<SearchResult<CompanyRecord>> {
  const d = await post(c, "/mixed_companies/search", {
    page: q.page, per_page: PER_PAGE,
    ...(q.name ? { q_organization_name: q.name } : {}),
    ...(q.country ? { organization_locations: [q.country] } : {}),
    ...(q.keyword ? { q_organization_keyword_tags: [q.keyword] } : {}),
  });
  const rows = [...(d.organizations ?? []), ...(d.accounts ?? [])];
  const total = d.pagination?.total_entries ?? null;
  return {
    results: rows.map((o: any) => ({
      provider: "apollo" as const, externalId: String(o.organization_id ?? o.id ?? ""), name: o.name ?? "",
      domain: o.primary_domain ?? o.domain ?? domainOf(o.website_url), website: o.website_url ?? "",
      country: o.country ?? "", headquarters: [o.city, o.country].filter(Boolean).join(", "), phone: o.phone ?? o.primary_phone?.number ?? "",
    })),
    total, page: q.page, hasMore: total === null ? rows.length >= PER_PAGE : q.page * PER_PAGE < total, notices: [],
  };
}

export async function enrichPerson(
  c: ApolloCreds,
  q: { externalId?: string; firstName?: string; lastName?: string; email?: string | null; domain?: string; phoneWebhook?: string },
): Promise<PersonRecord | null> {
  const d = await post(c, "/people/match", {
    ...(q.externalId ? { id: q.externalId } : {
      ...(q.firstName ? { first_name: q.firstName } : {}), ...(q.lastName ? { last_name: q.lastName } : {}),
      ...(q.email ? { email: q.email } : {}), ...(q.domain ? { domain: q.domain } : {}),
    }),
    reveal_personal_emails: false,
    // Phone numbers arrive later through the webhook, not in this response.
    ...(q.phoneWebhook ? { reveal_phone_number: true, webhook_url: q.phoneWebhook } : {}),
  });
  return d?.person ? mapPerson(d.person) : null;
}

/** One-result search: proves that the key works for the endpoint the app depends on. */
export async function testKey(c: ApolloCreds) {
  await post(c, "/mixed_people/api_search", { page: 1, per_page: 1, person_titles: ["Chief Risk Officer"] });
}

export function phoneFromWebhook(body: any): string {
  const p = body?.people?.[0] ?? body?.person ?? body;
  const n = p?.phone_numbers?.[0];
  return n?.sanitized_number ?? n?.raw_number ?? "";
}
