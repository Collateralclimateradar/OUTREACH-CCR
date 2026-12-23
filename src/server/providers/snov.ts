import { AppError } from "../errors";
import { call } from "./http";
import type { EmailStatus, PeopleSearch, PersonRecord, SearchResult } from "./types";

const BASE = "https://api.snov.io";
export type SnovCreds = { clientId: string; clientSecret: string };

const tokens = new Map<string, { token: string; exp: number }>();

async function token(c: SnovCreds): Promise<string> {
  const hit = tokens.get(c.clientId + c.clientSecret);
  if (hit && hit.exp > Date.now()) return hit.token;
  const d = await call("Snov.io", `${BASE}/v1/oauth/access_token`, {
    method: "POST", json: { grant_type: "client_credentials", client_id: c.clientId, client_secret: c.clientSecret },
  });
  if (!d?.access_token) throw new AppError("Snov.io did not return an access token. Check the API user ID and secret.", 502, "provider_auth");
  tokens.set(c.clientId + c.clientSecret, { token: d.access_token, exp: Date.now() + (Number(d.expires_in ?? 3600) - 60) * 1000 });
  return d.access_token;
}
export const forgetTokens = () => tokens.clear();

async function api(c: SnovCreds, method: string, path: string, json?: unknown) {
  return call("Snov.io", `${BASE}${path}`, { method, headers: { Authorization: `Bearer ${await token(c)}` }, json });
}

function taskHash(d: any): string {
  const h = d?.meta?.task_hash ?? d?.data?.task_hash ?? d?.task_hash ?? String(d?.links?.result ?? "").match(/(?:task_hash=|result\/)([\w-]+)/)?.[1];
  if (!h) throw new AppError("Snov.io did not start the task. Try again.", 502, "provider_error");
  return String(h);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Snov.io runs lookups in the background. Returns null when the task is still running after `waitMs`. */
async function result(c: SnovCreds, path: string, waitMs: number): Promise<any | null> {
  const end = Date.now() + waitMs;
  for (let delay = 700; ; delay = Math.min(delay * 1.5, 3000)) {
    const d = await api(c, "GET", path);
    if (d?.status !== "in_progress") return d;
    if (Date.now() + delay > end) return null;
    await sleep(delay);
  }
}

export function mapSmtp(s: unknown): EmailStatus {
  return s === "valid" ? "verified" : s === "not_valid" ? "invalid" : s === "unknown" ? "risky" : "unverified";
}

function mapProspect(p: any, domain: string): PersonRecord {
  const hash = String(p.search_emails_start ?? "").split("/").pop() ?? "";
  return {
    provider: "snov", externalId: hash, firstName: p.first_name ?? "", lastName: p.last_name ?? "", lastNameHidden: false,
    jobTitle: p.position ?? "", department: "", seniority: "", country: "",
    linkedinUrl: /linkedin\.com/.test(p.source_page ?? "") ? p.source_page : "",
    email: null, emailStatus: "unverified", hasEmail: hash ? null : false, hasPhone: null, phone: "",
    institution: { name: "", domain, website: `https://${domain}`, country: "" },
  };
}

const TASK = /^[\w-]{6,200}$/;

export async function searchPeople(c: SnovCreds, q: PeopleSearch, resume?: string, waitMs = 20000): Promise<SearchResult<PersonRecord>> {
  if (!q.domain) throw new AppError("Snov.io searches by company domain. Choose an institution with a website, or enter its domain.", 422, "domain_required");
  const ignored = [q.country && "country", q.seniorities.length && "seniority", q.department && "department", q.emailStatus && "email status"].filter(Boolean);
  const notices = ["Snov.io returns names and positions first. Enrich a contact to look for their email; this uses Snov.io credits."];
  if (ignored.length) notices.push(`Snov.io cannot filter by ${ignored.join(", ")}, so those filters were not applied.`);
  if (q.titles.length > 10) notices.push("Snov.io accepts 10 job titles per search. The first 10 were used.");
  if (resume && !TASK.test(resume)) throw new AppError("That search reference is not valid.");
  const hash = resume ?? taskHash(await api(c, "POST", "/v2/domain-search/prospects/start", {
    domain: q.domain, page: q.page, ...(q.titles.length ? { positions: q.titles.slice(0, 10) } : {}),
  }));
  const d = await result(c, `/v2/domain-search/prospects/result/${hash}`, waitMs);
  if (!d) return { results: [], total: null, page: q.page, hasMore: false, notices, pending: hash };
  const rows: any[] = Array.isArray(d.data) ? d.data : (d.data?.prospects ?? []);
  const total = d.meta?.total_count ?? null;
  return { results: rows.map((p) => mapProspect(p, q.domain!)), total, page: q.page, hasMore: total === null ? rows.length === 20 : q.page * 20 < total, notices };
}

type Found = { email: string; status: EmailStatus };
/** Snov.io nests addresses differently per endpoint; collect `{email, smtp_status}` pairs wherever they are. */
export function collectEmails(node: any, out: Found[] = []): Found[] {
  if (Array.isArray(node)) node.forEach((n) => collectEmails(n, out));
  else if (node && typeof node === "object") {
    if (typeof node.email === "string" && node.email.includes("@"))
      out.push({ email: node.email.toLowerCase(), status: mapSmtp(node.smtp_status ?? node.result?.smtp_status) });
    else Object.values(node).forEach((n) => collectEmails(n, out));
  }
  return out;
}
const rank = { verified: 0, risky: 1, unverified: 2, invalid: 3 };
const best = (d: any) => collectEmails(d?.data).sort((a, b) => rank[a.status] - rank[b.status])[0] ?? null;
const stillRunning = () => new AppError("Snov.io is still working on this lookup. Try again in a minute.", 504, "provider_pending");

export async function findEmail(c: SnovCreds, q: { hash?: string; firstName: string; lastName: string; domain?: string }, waitMs = 20000): Promise<Found | null> {
  let d: any;
  if (q.hash && TASK.test(q.hash)) {
    const h = taskHash(await api(c, "POST", `/v2/domain-search/prospects/search-emails/start/${q.hash}`));
    d = await result(c, `/v2/domain-search/prospects/search-emails/result/${h}`, waitMs);
  } else {
    if (!q.domain || !q.lastName) throw new AppError("Snov.io needs a first name, last name and company domain to find an email.", 422, "domain_required");
    const h = taskHash(await api(c, "POST", "/v2/emails-by-domain-by-name/start", { rows: [{ first_name: q.firstName, last_name: q.lastName, domain: q.domain }] }));
    d = await result(c, `/v2/emails-by-domain-by-name/result?task_hash=${encodeURIComponent(h)}`, waitMs);
  }
  if (!d) throw stillRunning();
  return best(d);
}

export async function verifyEmail(c: SnovCreds, email: string, waitMs = 20000): Promise<EmailStatus> {
  const h = taskHash(await api(c, "POST", "/v2/email-verification/start", { emails: [email] }));
  const d = await result(c, `/v2/email-verification/result?task_hash=${encodeURIComponent(h)}`, waitMs);
  if (!d) throw stillRunning();
  const hit = collectEmails(d.data).find((x) => x.email === email.toLowerCase());
  if (!hit || hit.status === "unverified") throw new AppError("Snov.io did not return a verification result for this address.", 502, "provider_error");
  return hit.status;
}

export async function balance(c: SnovCreds): Promise<string | null> {
  const d = await api(c, "GET", "/v1/get-balance");
  const b = d?.data?.balance ?? d?.balance;
  return b === undefined || b === null ? null : String(b);
}

export async function lists(c: SnovCreds): Promise<{ id: string; name: string; contacts: number | null }[]> {
  const d = await api(c, "GET", "/v1/get-user-lists");
  const rows: any[] = Array.isArray(d) ? d : (d?.data ?? []);
  return rows.filter((l) => !l.isDeleted).map((l) => ({ id: String(l.id), name: l.name ?? "", contacts: l.contacts ?? null }));
}

export async function addToList(c: SnovCreds, listId: string, p: { email: string; firstName: string; lastName: string; position: string; companyName: string; companySite: string }) {
  const d = await api(c, "POST", "/v1/add-prospect-to-list", { listId, fullName: `${p.firstName} ${p.lastName}`.trim(), ...p });
  if (d?.success === false) throw new AppError("Snov.io did not add the contact to the list.", 502, "provider_error");
}
