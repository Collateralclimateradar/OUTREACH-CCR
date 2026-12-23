import { and, desc, eq, gte, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { db, emailMessages, followUps, pool, prospects } from "../db";
import { notify } from "../log";
import * as campaigns from "./campaigns";
import { googleAccount } from "./integrations";
import { claimNext, deliver, releaseStale, syncInbox } from "./mail";
import { getSettings, getValue } from "./settings";

const LOCK = 727003;

function startOfDay(tz: string): Date {
  const now = new Date();
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(now).map((x) => [x.type, Number(x.value)]));
  return new Date(now.getTime() - (p.hour * 3600 + p.minute * 60 + p.second) * 1000 - now.getMilliseconds());
}

/** Whether pacing rules allow another automated email right now. */
async function pacing(): Promise<boolean> {
  const s = await getSettings();
  const auto = inArray(emailMessages.kind, ["campaign", "follow_up"]);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(emailMessages)
    .where(and(auto, inArray(emailMessages.status, ["sent", "bounced", "uncertain"]), gte(emailMessages.claimedAt, startOfDay(s.timezone))));
  if (n >= s.dailyLimit) return false;
  const [last] = await db.select({ at: emailMessages.claimedAt }).from(emailMessages).where(and(auto, isNotNull(emailMessages.claimedAt))).orderBy(desc(emailMessages.claimedAt)).limit(1);
  return !last?.at || Date.now() - last.at.getTime() >= s.secondsBetween * 1000;
}

/** Turns approved follow-ups that are due into queued emails. The unique index on follow_up_id prevents repeats. */
async function queueFollowUps() {
  const due = await db.select({ f: followUps, email: prospects.email }).from(followUps).innerJoin(prospects, eq(prospects.id, followUps.prospectId))
    .where(and(eq(followUps.status, "pending"), isNotNull(followUps.approvedAt), lte(followUps.dueAt, new Date()), isNotNull(prospects.email)));
  for (const { f, email } of due)
    await db.insert(emailMessages).values({
      prospectId: f.prospectId, campaignId: f.campaignId, followUpId: f.id, kind: "follow_up", direction: "out", status: "queued",
      subject: f.subject, body: f.body, toEmail: email!, approvedBy: f.approvedBy,
    }).onConflictDoNothing();
}

async function remind() {
  const rows = await db.select({ id: followUps.id, first: prospects.firstName, last: prospects.lastName, pid: prospects.id }).from(followUps).innerJoin(prospects, eq(prospects.id, followUps.prospectId))
    .where(and(eq(followUps.status, "pending"), isNull(followUps.approvedAt), lte(followUps.dueAt, new Date()))).limit(100);
  for (const r of rows) await notify({ type: "follow_up", title: `Follow-up due: ${r.first} ${r.last}`.trim(), href: "/follow-ups", dedupeKey: `followup:${r.id}` });
}

export type TickResult = { ran: boolean; synced?: number; sent?: number; syncError?: string };

/** One pass of background work. Only one instance runs it at a time. */
export async function tick(): Promise<TickResult> {
  const client = await pool().connect();
  try {
    const { rows } = await client.query("select pg_try_advisory_lock($1) as ok", [LOCK]);
    if (!rows[0].ok) return { ran: false };
    try {
      return await work();
    } finally {
      await client.query("select pg_advisory_unlock($1)", [LOCK]);
    }
  } finally {
    client.release();
  }
}

async function work(): Promise<TickResult> {
  const out: TickResult = { ran: true, sent: 0 };
  await releaseStale();
  await campaigns.advance();
  await remind();
  if (!(await googleAccount())) return out;
  const last = (await getValue<number>("gmail_synced_at")) ?? 0;
  if (Date.now() - last > 120000) {
    try {
      out.synced = await syncInbox();
    } catch (e) {
      out.syncError = e instanceof Error ? e.message : "Sync failed";
    }
  }
  // Without a fresh look at the inbox we cannot rule out a reply, so nothing automated goes out.
  if (out.syncError) return out;
  await queueFollowUps();
  while (await pacing()) {
    const m = await claimNext();
    if (!m) break;
    const r = await deliver(m);
    if (r === "sent") out.sent!++;
    if (r === "stop" || r === "retry") break;
  }
  await campaigns.advance();
  return out;
}

const g = globalThis as unknown as { ccrWorker?: NodeJS.Timeout };
export function startWorker() {
  if (g.ccrWorker) return;
  let busy = false;
  g.ccrWorker = setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await tick(); } catch (e) { console.error("Background work failed:", e instanceof Error ? e.message : e); } finally { busy = false; }
  }, 15000);
  g.ccrWorker.unref();
}
