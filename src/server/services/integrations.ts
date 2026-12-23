import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { decrypt, encrypt, randomToken } from "../crypto";
import { db, integrations } from "../db";
import { AppError } from "../errors";
import * as apollo from "../providers/apollo";
import * as google from "../providers/google";
import { ProviderError } from "../providers/http";
import * as snov from "../providers/snov";

export type Provider = "apollo" | "snov" | "google" | "ai";
type GoogleSecret = google.GoogleTokens;
export type AiSecret = { apiKey: string };
export const DEFAULT_MODEL = "claude-opus-5-6";

export const appUrl = () => (process.env.APP_URL ?? process.env.RENDER_EXTERNAL_URL ?? "http://localhost:3000").replace(/\/$/, "");
export const googleRedirect = () => `${appUrl()}/api/integrations/google/callback`;

const row = async (p: Provider) => (await db.select().from(integrations).where(eq(integrations.provider, p)))[0];

function fromEnv(p: Provider): unknown {
  const e = process.env;
  if (p === "apollo" && e.APOLLO_API_KEY) return { apiKey: e.APOLLO_API_KEY };
  if (p === "snov" && e.SNOV_CLIENT_ID && e.SNOV_CLIENT_SECRET) return { clientId: e.SNOV_CLIENT_ID, clientSecret: e.SNOV_CLIENT_SECRET };
  if (p === "ai" && e.ANTHROPIC_API_KEY) return { apiKey: e.ANTHROPIC_API_KEY };
  return null;
}
const names = { apollo: "Apollo", snov: "Snov.io", google: "Gmail", ai: "The AI assistant" };

/** Credentials saved in Settings win over environment variables. */
export async function credentials<T>(p: "apollo" | "snov" | "ai"): Promise<T> {
  const r = await row(p);
  const c = r ? decrypt<T>(r.secret) : (fromEnv(p) as T | null);
  if (!c) throw new AppError(`${names[p]} is not connected. Add the credentials in Settings.`, 409, "not_connected", { provider: p });
  return c;
}
export async function isConfigured(p: "apollo" | "snov" | "ai") { return !!(await row(p)) || !!fromEnv(p); }
export async function aiModel() { return ((await row("ai"))?.meta.model as string) || process.env.AI_MODEL || DEFAULT_MODEL; }

async function save(p: Provider, secret: unknown, v: { status: "configured" | "connected" | "error"; account?: string; lastError?: string; meta?: Record<string, unknown> }) {
  const values = { secret: encrypt(secret), account: "", lastError: "", meta: {}, ...v, checkedAt: new Date() };
  await db.insert(integrations).values({ provider: p, ...values }).onConflictDoUpdate({ target: integrations.provider, set: values });
}

/** Saves keys only after the provider has accepted them. */
export async function connectKeys(p: "apollo" | "snov" | "ai", secret: any, meta: Record<string, unknown> = {}) {
  await testProvider(p, secret, meta.model as string | undefined);
  await save(p, secret, { status: "connected", meta });
}

export async function testProvider(p: "apollo" | "snov" | "ai", secret: any, model?: string) {
  if (p === "apollo") await apollo.testKey(secret);
  else if (p === "snov") { snov.forgetTokens(); await snov.balance(secret); }
  else await (await import("./ai")).testKey(secret, model ?? (await aiModel()));
}

export async function retest(p: Provider) {
  try {
    if (p === "google") await withGoogle((t) => google.profile(t));
    else await testProvider(p, await credentials(p));
    await db.update(integrations).set({ status: "connected", lastError: "", checkedAt: new Date() }).where(eq(integrations.provider, p));
  } catch (e) {
    await markError(p, e);
    throw e;
  }
}

export async function markError(p: Provider, e: unknown) {
  await db.update(integrations).set({ status: "error", lastError: e instanceof AppError ? e.message : "The last check failed.", checkedAt: new Date() }).where(eq(integrations.provider, p));
}

export async function disconnect(p: Provider) {
  if (p === "google") {
    const r = await row("google");
    if (r) await google.revoke(decrypt<GoogleSecret>(r.secret).refreshToken).catch(() => undefined);
  }
  snov.forgetTokens();
  await db.delete(integrations).where(eq(integrations.provider, p));
}

export function googleApp(): google.GoogleApp | null {
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = process.env;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}
function requireApp() {
  const a = googleApp();
  if (!a) throw new AppError("Google sign-in is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server.", 409, "not_configured");
  return a;
}

export function startGoogle() {
  const state = randomToken(), verifier = randomToken();
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { url: google.authUrl(requireApp(), googleRedirect(), state, challenge), state, verifier };
}

export async function finishGoogle(code: string, verifier: string) {
  const t = await google.exchangeCode(requireApp(), code, googleRedirect(), verifier);
  if (!t.refreshToken) throw new AppError("Google did not grant offline access. Remove CCR Outreach from your Google account permissions, then connect again.", 502);
  const missing = [google.SCOPES.send, google.SCOPES.read].filter((s) => !t.scope.includes(s));
  if (missing.length) throw new AppError("Gmail permission was not granted. Connect again and allow both sending and reading.", 403);
  const { emailAddress } = await google.profile(t.accessToken);
  const allowed = process.env.GOOGLE_ALLOWED_EMAIL?.toLowerCase();
  if (allowed && allowed !== emailAddress.toLowerCase()) {
    await google.revoke(t.refreshToken).catch(() => undefined);
    throw new AppError(`Only ${allowed} can be connected. You signed in as ${emailAddress}.`, 403);
  }
  await save("google", t, { status: "connected", account: emailAddress.toLowerCase(), meta: { calendar: t.scope.includes(google.SCOPES.calendar) } });
  return emailAddress;
}

export async function googleAccount(): Promise<string | null> {
  const r = await row("google");
  return r && googleApp() ? r.account : null;
}

/** Runs a call with a valid access token. Refreshes when it is near expiry, and once more on a 401. */
export async function withGoogle<T>(fn: (token: string, account: string) => Promise<T>): Promise<T> {
  const app = requireApp();
  const r = await row("google");
  if (!r) throw new AppError("Gmail is not connected. Connect it in Settings.", 409, "not_connected", { provider: "google" });
  let t = decrypt<GoogleSecret>(r.secret);
  const renew = async () => {
    try {
      t = await google.refresh(app, t);
    } catch (e) {
      if (e instanceof ProviderError && (e.httpStatus === 400 || e.httpStatus === 401)) {
        const err = new ProviderError("Google", "Google access has expired or been removed. Reconnect Gmail in Settings.", 401);
        await markError("google", err);
        throw err;
      }
      // Refreshing is safe to repeat, so a network failure here never means "maybe sent".
      if (e instanceof ProviderError) throw new ProviderError("Google", e.message, e.httpStatus || 503, false);
      throw e;
    }
    await db.update(integrations).set({ secret: encrypt(t), status: "connected", lastError: "" }).where(eq(integrations.provider, "google"));
  };
  if (t.expiresAt < Date.now()) await renew();
  try {
    return await fn(t.accessToken, r.account);
  } catch (e) {
    if (!(e instanceof ProviderError) || e.httpStatus !== 401) throw e;
    await renew();
    return fn(t.accessToken, r.account);
  }
}

export async function statuses() {
  const rows = await db.select().from(integrations);
  const get = (p: Provider) => {
    const r = rows.find((x) => x.provider === p);
    const env = !r && !!fromEnv(p);
    return {
      provider: p, status: r?.status ?? (env ? "configured" : "disconnected"), account: r?.account ?? "", lastError: r?.lastError ?? "",
      checkedAt: r?.checkedAt ?? null, fromEnvironment: env, meta: r?.meta ?? {},
    };
  };
  return { apollo: get("apollo"), snov: get("snov"), ai: { ...get("ai"), model: await aiModel() }, google: { ...get("google"), configured: !!googleApp(), redirectUri: googleRedirect() } };
}
