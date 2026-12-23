import { randomBytes } from "node:crypto";
import { call } from "./http";

export type GoogleApp = { clientId: string; clientSecret: string };
export type GoogleTokens = { accessToken: string; refreshToken: string; expiresAt: number; scope: string };
export const SCOPES = {
  send: "https://www.googleapis.com/auth/gmail.send",
  read: "https://www.googleapis.com/auth/gmail.readonly",
  calendar: "https://www.googleapis.com/auth/calendar.events",
};
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

export function authUrl(app: GoogleApp, redirectUri: string, state: string, challenge: string) {
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: app.clientId, redirect_uri: redirectUri, response_type: "code", scope: ["openid", "email", ...Object.values(SCOPES)].join(" "),
    access_type: "offline", prompt: "consent", state, code_challenge: challenge, code_challenge_method: "S256",
  })}`;
}

export async function exchangeCode(app: GoogleApp, code: string, redirectUri: string, verifier: string): Promise<GoogleTokens> {
  const d = await call("Google", "https://oauth2.googleapis.com/token", {
    method: "POST", form: { grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: app.clientId, client_secret: app.clientSecret, code_verifier: verifier },
  });
  return { accessToken: d.access_token, refreshToken: d.refresh_token ?? "", expiresAt: Date.now() + (d.expires_in - 60) * 1000, scope: d.scope ?? "" };
}

export async function refresh(app: GoogleApp, t: GoogleTokens): Promise<GoogleTokens> {
  const d = await call("Google", "https://oauth2.googleapis.com/token", {
    method: "POST", form: { grant_type: "refresh_token", refresh_token: t.refreshToken, client_id: app.clientId, client_secret: app.clientSecret },
  });
  return { ...t, accessToken: d.access_token, refreshToken: d.refresh_token ?? t.refreshToken, expiresAt: Date.now() + (d.expires_in - 60) * 1000, scope: d.scope ?? t.scope };
}

export const revoke = (token: string) => call("Google", "https://oauth2.googleapis.com/revoke", { method: "POST", form: { token } });
export const profile = (t: string): Promise<{ emailAddress: string }> => call("Gmail", `${GMAIL}/profile`, { headers: bearer(t) });

const clean = (s: string) => s.replace(/[\r\n]+/g, " ").trim();
const encodeHeader = (s: string) => {
  s = clean(s);
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  // RFC 2047 limits each encoded word to 75 characters; split on whole characters.
  const words: string[] = [];
  let cur = "";
  for (const ch of s) {
    if (Buffer.byteLength(cur + ch) > 42) { words.push(cur); cur = ""; }
    cur += ch;
  }
  words.push(cur);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w).toString("base64")}?=`).join("\r\n ");
};

export type Outgoing = { from: string; fromName: string; to: string; subject: string; body: string; inReplyTo?: string | null; unsubscribeUrl?: string };

export function buildMime(m: Outgoing): string {
  const name = clean(m.fromName).replace(/["\\]/g, "");
  const from = /^[\x20-\x7e]*$/.test(name) ? `"${name}"` : encodeHeader(name);
  return [
    `From: ${from} <${clean(m.from)}>`,
    `To: ${clean(m.to)}`,
    `Subject: ${encodeHeader(m.subject)}`,
    ...(m.inReplyTo ? [`In-Reply-To: ${clean(m.inReplyTo)}`, `References: ${clean(m.inReplyTo)}`] : []),
    ...(m.unsubscribeUrl ? [`List-Unsubscribe: <${m.unsubscribeUrl}>`, "List-Unsubscribe-Post: List-Unsubscribe=One-Click"] : []),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(m.body.replace(/\r?\n/g, "\r\n")).toString("base64").replace(/.{76}/g, "$&\r\n"),
  ].join("\r\n");
}

export async function send(t: string, m: Outgoing, threadId?: string | null): Promise<{ id: string; threadId: string }> {
  return call("Gmail", `${GMAIL}/messages/send`, {
    method: "POST", headers: bearer(t), json: { raw: Buffer.from(buildMime(m)).toString("base64url"), ...(threadId ? { threadId } : {}) }, timeoutMs: 40000,
  });
}

export type GmailMessage = {
  id: string; threadId: string; from: string; to: string[]; subject: string; body: string; rfcId: string; date: Date;
  headers: Record<string, string>;
};
const address = (s: string) => (s.match(/<([^>]+)>/)?.[1] ?? s).trim().toLowerCase();

function textOf(part: any): string {
  if (!part) return "";
  const data = () => Buffer.from(part.body?.data ?? "", "base64url").toString("utf8");
  if (part.mimeType === "text/plain") return data();
  const kids: any[] = part.parts ?? [];
  const plain = kids.map((k) => (k.mimeType?.startsWith("multipart/") || k.mimeType === "text/plain" ? textOf(k) : "")).find(Boolean);
  if (plain) return plain;
  const html = part.mimeType === "text/html" ? data() : kids.map(textOf).find(Boolean) ?? "";
  return html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>|<\/(p|div|tr)>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\n{3,}/g, "\n\n").trim();
}

export function parseMessage(d: any): GmailMessage {
  const headers: Record<string, string> = {};
  for (const h of d.payload?.headers ?? []) headers[h.name.toLowerCase()] = h.value;
  return {
    id: d.id, threadId: d.threadId, headers, from: address(headers.from ?? ""),
    to: `${headers.to ?? ""},${headers.cc ?? ""}`.split(",").filter((s) => s.includes("@")).map(address),
    subject: headers.subject ?? "", rfcId: headers["message-id"] ?? "", date: new Date(Number(d.internalDate)), body: textOf(d.payload).slice(0, 50000),
  };
}

export async function getMessage(t: string, id: string, format: "full" | "metadata"): Promise<GmailMessage> {
  return parseMessage(await call("Gmail", `${GMAIL}/messages/${encodeURIComponent(id)}?format=${format}`, { headers: bearer(t) }));
}

export async function listMessages(t: string, q: string, pageToken?: string): Promise<{ ids: { id: string; threadId: string }[]; next?: string }> {
  const d = await call("Gmail", `${GMAIL}/messages?${new URLSearchParams({ q, maxResults: "100", ...(pageToken ? { pageToken } : {}) })}`, { headers: bearer(t) });
  return { ids: d.messages ?? [], next: d.nextPageToken };
}

export type CalendarEvent = { summary: string; description: string; location: string; start: Date; end: Date; attendee?: string };
const eventBody = (e: CalendarEvent) => ({
  summary: e.summary, description: e.description, location: e.location,
  start: { dateTime: e.start.toISOString() }, end: { dateTime: e.end.toISOString() },
  ...(e.attendee ? { attendees: [{ email: e.attendee }] } : {}),
});
const CAL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const updates = (invite: boolean) => `sendUpdates=${invite ? "all" : "none"}`;
export const newEventId = () => randomBytes(16).toString("hex");
export const createEvent = (t: string, id: string, e: CalendarEvent): Promise<{ id: string }> =>
  call("Google Calendar", `${CAL}?${updates(!!e.attendee)}`, { method: "POST", headers: bearer(t), json: { id, ...eventBody(e) } });
export const updateEvent = (t: string, id: string, e: CalendarEvent, notifyGuests: boolean) =>
  call("Google Calendar", `${CAL}/${id}?${updates(notifyGuests)}`, { method: "PATCH", headers: bearer(t), json: eventBody(e) });
export const deleteEvent = (t: string, id: string, notifyGuests: boolean) =>
  call("Google Calendar", `${CAL}/${id}?${updates(notifyGuests)}`, { method: "DELETE", headers: bearer(t) });
