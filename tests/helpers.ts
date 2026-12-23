import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { vi } from "vitest";
import { encrypt } from "@/server/crypto";
import { createSession, COOKIE } from "@/server/auth";
import { db, integrations, pool, prospects, users } from "@/server/db";
import { dispatch } from "@/server/api/router";
import "@/server/api/routes";
import { saveSettings, setValue } from "@/server/services/settings";
import { ensureTemplates } from "@/server/services/templates";

export const ACCOUNT = "founder@ccr.test";
let migrated = false;

export async function reset() {
  if (!migrated) { await migrate(drizzle(pool()), { migrationsFolder: "./drizzle" }); migrated = true; }
  const { rows } = await db.execute(sql`select string_agg(quote_ident(tablename), ',') t from pg_tables where schemaname = 'public'`);
  await db.execute(sql.raw(`truncate ${rows[0].t} cascade`));
}

export async function user(role: "owner" | "member" = "owner") {
  const [u] = await db.insert(users).values({ email: `${role}-${Math.random()}@ccr.test`, name: role, passwordHash: "x", role }).returning();
  return { ...u, token: await createSession(u.id) };
}

export async function api(method: string, path: string, o: { token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const res = await dispatch(new Request(`https://outreach.test/api${path}`, {
    method, headers: { host: "outreach.test", origin: "https://outreach.test", ...(o.token ? { cookie: `${COOKIE}=${o.token}` } : {}), ...o.headers }, body: o.body === undefined ? undefined : JSON.stringify(o.body),
  }));
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}

export async function connectGmail(expiresAt = Date.now() + 3600e3) {
  await db.insert(integrations).values({ provider: "google", secret: encrypt({ accessToken: "at", refreshToken: "rt", expiresAt, scope: "" }), account: ACCOUNT, status: "connected" });
  await saveSettings({ secondsBetween: 0, senderName: "Founder", dailyLimit: 100 });
  await ensureTemplates();
  // Inbox counts as freshly read unless a test says otherwise.
  await setValue("gmail_synced_at", Date.now());
}

export const person = async (v: Partial<typeof prospects.$inferInsert> = {}) =>
  (await db.insert(prospects).values({ firstName: "Test", lastName: "Person", email: `p${Math.random()}@bank.test`, ...v }).returning())[0];

type Call = { url: string; method: string; body: any; headers: Record<string, string> };
type Reply = { status?: number; json?: unknown; headers?: Record<string, string> } | "network-error";

/** Stands in for the outside services at the network boundary. Unknown URLs fail the test. */
export function network(handler: (c: Call) => Reply | undefined) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (input: any, init: any = {}) => {
    const url = String(input?.url ?? input);
    let body = init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : init.body;
    try { body = typeof body === "string" ? JSON.parse(body) : body; } catch { /* keep text */ }
    const c = { url, method: init.method ?? "GET", body, headers: init.headers ?? {} };
    calls.push(c);
    const r = handler(c);
    if (r === undefined) throw new Error(`Unexpected request: ${c.method} ${url}`);
    if (r === "network-error") throw new TypeError("fetch failed");
    return new Response(r.json === undefined ? null : JSON.stringify(r.json), { status: r.status ?? 200, headers: r.headers });
  });
  return calls;
}

let n = 0;
export const gmail = (over: (c: Call) => Reply | undefined = () => undefined) => network((c) => {
  const o = over(c);
  if (o !== undefined) return o;
  if (c.url.includes("/messages/send")) { n++; return { json: { id: `g${n}`, threadId: c.body.threadId ?? `t${n}` } }; }
  if (/\/messages\/g\d+\?/.test(c.url)) return { json: { id: "x", threadId: "x", internalDate: "0", payload: { headers: [{ name: "Message-ID", value: "<sent@gmail>" }] } } };
  if (c.url.includes("/messages?")) return { json: {} };
  return undefined;
});
export const sends = (calls: Call[]) => calls.filter((c) => c.url.includes("/messages/send"));
export const mime = (c: Call) => {
  const raw = Buffer.from(c.body.raw, "base64url").toString();
  const [head, body] = raw.split("\r\n\r\n");
  return { head, body: Buffer.from(body, "base64").toString() };
};
