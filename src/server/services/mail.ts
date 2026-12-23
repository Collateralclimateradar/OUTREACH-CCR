import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { sign } from "../crypto";
import { campaigns, db, emailMessages, followUps, prospects, suppressions, templates, type Tx } from "../db";
import { AppError, notFound } from "../errors";
import { activity, notify } from "../log";
import * as google from "../providers/google";
import { ProviderError } from "../providers/http";
import { appUrl, googleAccount, withGoogle } from "./integrations";
import { getSettings, getValue, setValue } from "./settings";
import { render } from "@/lib/domain";

type Message = typeof emailMessages.$inferSelect;
type Prospect = typeof prospects.$inferSelect;

const optOut = (email: string) => sign("unsubscribe", email.toLowerCase());

export async function isSuppressed(email: string) {
  return (await db.select().from(suppressions).where(eq(suppressions.email, email.toLowerCase()))).length > 0;
}

/** Why this address must not be emailed, or null when it may be. */
export async function blockReason(p: Prospect): Promise<string | null> {
  if (p.archivedAt) return "Prospect is archived";
  if (!p.email) return "No email address";
  if (p.emailStatus === "invalid") return "Email address is invalid";
  if (await isSuppressed(p.email)) return "On the do-not-contact list";
  return null;
}

export async function suppress(email: string, reason: string) {
  email = email.trim().toLowerCase();
  await db.insert(suppressions).values({ email, reason }).onConflictDoNothing();
  const [p] = await db.select().from(prospects).where(eq(prospects.email, email));
  if (p) {
    await stopAutomation(p.id, reason);
    await activity({ prospectId: p.id, institutionId: p.institutionId, type: "suppressed", summary: `Added to the do-not-contact list: ${reason}` });
  }
}

/** Cancels everything that would otherwise go out without a person looking at it again. */
export async function stopAutomation(prospectId: string, reason: string) {
  await db.update(emailMessages).set({ status: "cancelled", error: reason })
    .where(and(eq(emailMessages.prospectId, prospectId), eq(emailMessages.status, "queued"), inArray(emailMessages.kind, ["campaign", "follow_up"])));
  await db.update(followUps).set({ status: "cancelled", statusReason: reason, completedAt: new Date() })
    .where(and(eq(followUps.prospectId, prospectId), eq(followUps.status, "pending")));
}

const early = ["identified", "contacted"];

async function lastInThread(prospectId: string) {
  const [m] = await db.select().from(emailMessages)
    .where(and(eq(emailMessages.prospectId, prospectId), isNotNull(emailMessages.gmailThreadId), inArray(emailMessages.status, ["sent", "received"])))
    .orderBy(desc(emailMessages.sentAt)).limit(1);
  return m ?? null;
}

async function hasReplySince(prospectId: string, since: Date) {
  const [m] = await db.select({ id: emailMessages.id }).from(emailMessages)
    .where(and(eq(emailMessages.prospectId, prospectId), eq(emailMessages.direction, "in"), eq(emailMessages.autoReply, false), eq(emailMessages.status, "received"), gt(emailMessages.sentAt, since))).limit(1);
  return !!m;
}

/** Last checks, made immediately before sending. */
async function guard(m: Message, p: Prospect): Promise<string | null> {
  const blocked = await blockReason(p);
  if (blocked) return blocked;
  if (p.email !== m.toEmail) return "The prospect's email address changed after approval";
  if (m.kind === "campaign" && m.campaignId) {
    const [c] = await db.select().from(campaigns).where(eq(campaigns.id, m.campaignId));
    if (c?.approvedAt && (await hasReplySince(p.id, c.approvedAt))) return "Prospect replied";
  }
  if (m.kind === "follow_up" && m.followUpId) {
    const [f] = await db.select().from(followUps).where(eq(followUps.id, m.followUpId));
    if (f && (await hasReplySince(p.id, f.createdAt))) return "Prospect replied";
  }
  return null;
}

const set = (id: string, v: Partial<Message>) => db.update(emailMessages).set(v).where(eq(emailMessages.id, id));

export type DeliveryOutcome = "sent" | "cancelled" | "failed" | "uncertain" | "retry" | "stop";

/** Sends one message that this process has already claimed (status = sending). */
export async function deliver(m: Message): Promise<DeliveryOutcome> {
  const [p] = await db.select().from(prospects).where(eq(prospects.id, m.prospectId));
  const why = p ? await guard(m, p) : "Prospect no longer exists";
  if (why) {
    await set(m.id, { status: "cancelled", error: why });
    if (m.followUpId) await db.update(followUps).set({ status: "cancelled", statusReason: why, completedAt: new Date() }).where(eq(followUps.id, m.followUpId));
    return "cancelled";
  }
  const s = await getSettings();
  const previous = m.kind === "campaign" ? null : await lastInThread(p.id);
  const bulk = m.kind !== "direct";
  const token = optOut(m.toEmail);
  const footer = bulk ? `\n\n${s.postalAddress ? `${s.postalAddress}\n` : ""}If you would rather not hear from us, you can opt out here: ${appUrl()}/u/${token}` : "";
  let sent: { id: string; threadId: string; from: string };
  try {
    sent = await withGoogle(async (token, account) => ({
      from: account,
      ...(await google.send(token, {
        from: account, fromName: s.senderName || account, to: m.toEmail, subject: m.subject, body: m.body + footer,
        inReplyTo: previous?.rfcMessageId, unsubscribeUrl: bulk ? `${appUrl()}/api/unsubscribe/${token}` : undefined,
      }, previous?.gmailThreadId)),
    }));
  } catch (e) {
    const err = e instanceof AppError ? e.message : "Unexpected error while sending.";
    if (!(e instanceof AppError)) console.error("Send failed:", e instanceof Error ? e.message : e);
    if (e instanceof ProviderError && e.ambiguous) {
      // Gmail may have accepted it. Sending again could reach a client twice, so a person decides.
      await set(m.id, { status: "uncertain", error: `${err} The email may have been sent. Check your Gmail Sent folder.` });
      await notify({ type: "attention", title: `Check whether an email to ${p.firstName} ${p.lastName} was sent`, href: `/prospects/${p.id}`, dedupeKey: `uncertain:${m.id}` });
      return "uncertain";
    }
    if (e instanceof AppError && ["not_connected", "not_configured", "provider_auth"].includes(e.code)) {
      await set(m.id, { status: "queued", claimedAt: null, error: err });
      await notify({ type: "attention", title: "Sending is on hold. Reconnect Gmail in Settings.", href: "/settings", dedupeKey: `gmail-auth:${new Date().toISOString().slice(0, 10)}` });
      return "stop";
    }
    if (e instanceof ProviderError && (e.httpStatus === 429 || (e.httpStatus === 403 && /limit|quota|rate/i.test(e.message)) || e.httpStatus === 503)) {
      await set(m.id, { status: "queued", claimedAt: null, error: err, scheduledAt: new Date(Date.now() + (e.retryAfter ?? 900) * 1000) });
      return "retry";
    }
    await set(m.id, { status: "failed", error: err });
    return "failed";
  }
  await recordSent(m, p, sent);
  // Gmail assigns the Message-ID that replies need. Missing it must not undo a completed send.
  await withGoogle((t) => google.getMessage(t, sent.id, "metadata")).then((g) => set(m.id, { rfcMessageId: g.rfcId || null })).catch(() => undefined);
  return "sent";
}

async function recordSent(m: Message, p: Prospect, sent: { id: string | null; threadId: string | null; from: string }) {
  const now = new Date();
  await db.transaction(async (tx) => {
    if (sent.id) await tx.delete(emailMessages).where(and(eq(emailMessages.gmailMessageId, sent.id), ne(emailMessages.id, m.id)));
    await tx.update(emailMessages).set({ status: "sent", sentAt: now, gmailMessageId: sent.id, gmailThreadId: sent.threadId, fromEmail: sent.from, error: "" }).where(eq(emailMessages.id, m.id));
    await tx.update(prospects).set({ lastContactedAt: now, ...(p.stage === "identified" ? { stage: "contacted" } : {}) }).where(eq(prospects.id, p.id));
    await activity({ prospectId: p.id, institutionId: p.institutionId, userId: m.approvedBy, type: "email_sent", summary: `Email sent: ${m.subject}` }, tx);
    if (m.followUpId) await tx.update(followUps).set({ status: "done", completedAt: now }).where(eq(followUps.id, m.followUpId));
    if (m.kind === "campaign" && m.campaignId) await planFollowUp(tx, m, p, now);
  });
}

async function planFollowUp(tx: Tx, m: Message, p: Prospect, sentAt: Date) {
  const [c] = await tx.select().from(campaigns).where(eq(campaigns.id, m.campaignId!));
  if (!c?.followUpDays) return;
  const [t] = await tx.select().from(templates).where(eq(templates.kind, "follow_up")).orderBy(templates.createdAt).limit(1);
  const vars = await variables(p);
  await tx.insert(followUps).values({
    prospectId: p.id, campaignId: c.id, dueAt: new Date(sentAt.getTime() + c.followUpDays * 864e5), priority: p.priority,
    subject: `Re: ${m.subject}`, body: t ? render(t.body, vars).text : "", nextAction: "Review and approve the follow-up email",
  });
}

export async function variables(p: Prospect) {
  const s = await getSettings();
  const inst = p.institutionId ? await db.query.institutions.findFirst({ where: (t, o) => o.eq(t.id, p.institutionId!) }) : null;
  return {
    first_name: p.firstName, last_name: p.lastName, position: p.jobTitle, institution: inst?.name ?? "", country: p.country || inst?.country || "",
    context: p.context, sender_name: s.senderName, sender_title: s.senderTitle,
  };
}

const withSignature = (body: string, signature: string) => (signature && !body.includes(signature) ? `${body.trimEnd()}\n\n${signature}` : body);

/** One email written and confirmed by a person. `clientKey` makes a double click harmless. */
export async function sendDirect(v: { prospectId: string; subject: string; body: string; clientKey: string; userId: string }) {
  const [p] = await db.select().from(prospects).where(eq(prospects.id, v.prospectId));
  if (!p) throw notFound("The prospect");
  const why = await blockReason(p);
  if (why) throw new AppError(`This email cannot be sent. ${why}.`, 409, "blocked");
  if (!(await googleAccount())) throw new AppError("Gmail is not connected. Connect it in Settings.", 409, "not_connected");
  const unresolved = [...render(v.subject, {}).missing, ...render(v.body, {}).missing];
  if (unresolved.length) throw new AppError(`Fill in or remove these placeholders first: ${unresolved.join(", ")}.`, 422, "placeholders");
  const s = await getSettings();
  const [m] = await db.insert(emailMessages).values({
    prospectId: p.id, kind: "direct", direction: "out", status: "sending", claimedAt: new Date(), clientKey: v.clientKey,
    subject: v.subject, body: withSignature(v.body, s.signature), toEmail: p.email!, approvedBy: v.userId,
  }).onConflictDoNothing({ target: emailMessages.clientKey }).returning();
  if (m) {
    const outcome = await deliver(m);
    // Nobody is waiting for a direct email later, so it never stays queued.
    if (outcome === "stop" || outcome === "retry") await set(m.id, { status: "failed" });
  }
  const [row] = await db.select().from(emailMessages).where(eq(emailMessages.clientKey, v.clientKey));
  return row;
}

/** Atomically takes the next due message, so two workers can never send the same one. */
export async function claimNext(): Promise<Message | null> {
  const [m] = await db.update(emailMessages).set({ status: "sending", claimedAt: new Date() }).where(eq(emailMessages.id, sql`(
    select m.id from email_messages m left join campaigns c on c.id = m.campaign_id
    where m.status = 'queued' and m.scheduled_at <= now() and (m.kind <> 'campaign' or c.status = 'active')
    order by m.scheduled_at, m.created_at limit 1 for update of m skip locked)`)).returning();
  return m ?? null;
}

/** A process that stopped mid-send leaves a claimed row. We cannot know if Gmail accepted it. */
export async function releaseStale() {
  await db.update(emailMessages).set({ status: "uncertain", error: "The server stopped while sending. Check your Gmail Sent folder before retrying." })
    .where(and(eq(emailMessages.status, "sending"), lt(emailMessages.claimedAt, new Date(Date.now() - 5 * 60000))));
}

export async function resolveUncertain(id: string, outcome: "sent" | "retry") {
  const [m] = await db.select().from(emailMessages).where(eq(emailMessages.id, id));
  if (!m) throw notFound("The email");
  if (!["uncertain", "failed"].includes(m.status) || (m.status === "failed" && outcome === "sent")) throw new AppError("This email does not need a decision.", 409);
  if (outcome === "retry") {
    const [claimed] = await db.update(emailMessages).set({ status: "sending", claimedAt: new Date(), error: "" })
      .where(and(eq(emailMessages.id, id), eq(emailMessages.status, m.status))).returning();
    if (claimed) await deliver(claimed);
  } else {
    const [p] = await db.select().from(prospects).where(eq(prospects.id, m.prospectId));
    await recordSent(m, p, { id: null, threadId: null, from: (await googleAccount()) ?? "" });
  }
  return (await db.select().from(emailMessages).where(eq(emailMessages.id, id)))[0];
}

const isBounce = (g: google.GmailMessage) => /^(mailer-daemon|postmaster)@/.test(g.from) || /report-type="?delivery-status/i.test(g.headers["content-type"] ?? "");
const isAuto = (g: google.GmailMessage) =>
  (!!g.headers["auto-submitted"] && g.headers["auto-submitted"].toLowerCase() !== "no") || "x-autoreply" in g.headers || "x-autorespond" in g.headers || /^(out of office|automatic reply)/i.test(g.subject);

/** Stores a Gmail message when it belongs to a prospect. Everything else in the mailbox is ignored. */
export async function ingest(g: google.GmailMessage, account: string): Promise<boolean> {
  const out = g.from === account;
  const [inThread] = await db.select().from(emailMessages).where(eq(emailMessages.gmailThreadId, g.threadId)).orderBy(desc(emailMessages.sentAt)).limit(1);
  if (isBounce(g)) {
    // Only a hard failure on a message we sent counts. Delay notices are ignored.
    if (!inThread || /delay/i.test(g.subject)) return false;
    const [m] = await db.update(emailMessages).set({ status: "bounced", error: "The receiving server rejected this address." })
      .where(and(eq(emailMessages.gmailThreadId, g.threadId), eq(emailMessages.direction, "out"), eq(emailMessages.status, "sent"))).returning();
    if (!m) return false;
    await db.update(prospects).set({ emailStatus: "invalid", emailCheckedAt: new Date() }).where(and(eq(prospects.id, m.prospectId), eq(prospects.email, m.toEmail)));
    await stopAutomation(m.prospectId, "Email bounced");
    await activity({ prospectId: m.prospectId, type: "email_bounced", summary: `Email to ${m.toEmail} bounced`, createdAt: g.date });
    return true;
  }
  const parties = out ? g.to : [g.from];
  const [p] = inThread
    ? await db.select().from(prospects).where(eq(prospects.id, inThread.prospectId))
    : parties.length ? await db.select().from(prospects).where(inArray(prospects.email, parties)).limit(1) : [];
  if (!p) return false;
  if (out) {
    // This settles an uncertain send: the message is in Gmail after all.
    const [u] = await db.select().from(emailMessages).where(and(
      eq(emailMessages.prospectId, p.id), eq(emailMessages.status, "uncertain"), eq(emailMessages.subject, g.subject), lt(emailMessages.claimedAt, new Date(g.date.getTime() + 60000)))).limit(1);
    if (u) { await recordSent(u, p, { id: g.id, threadId: g.threadId, from: account }); return true; }
  }
  const auto = !out && isAuto(g);
  const [row] = await db.insert(emailMessages).values({
    prospectId: p.id, kind: "external", direction: out ? "out" : "in", status: out ? "sent" : "received", subject: g.subject, body: g.body,
    fromEmail: g.from, toEmail: g.to[0] ?? "", sentAt: g.date, scheduledAt: g.date, gmailMessageId: g.id, gmailThreadId: g.threadId, rfcMessageId: g.rfcId, autoReply: auto,
  }).onConflictDoNothing().returning();
  if (!row) return false;
  if (out) {
    await db.update(prospects).set({ lastContactedAt: sql`greatest(${prospects.lastContactedAt}, ${g.date.toISOString()}::timestamptz)`, ...(p.stage === "identified" ? { stage: "contacted" } : {}) }).where(eq(prospects.id, p.id));
    await activity({ prospectId: p.id, institutionId: p.institutionId, type: "email_sent", summary: `Email sent from Gmail: ${g.subject}`, createdAt: g.date });
  } else if (auto) {
    await activity({ prospectId: p.id, institutionId: p.institutionId, type: "auto_reply", summary: `Automatic reply: ${g.subject}`, createdAt: g.date });
  } else {
    await db.update(prospects).set({ repliedAt: sql`greatest(${prospects.repliedAt}, ${g.date.toISOString()}::timestamptz)`, ...(early.includes(p.stage) ? { stage: "replied" } : {}) }).where(eq(prospects.id, p.id));
    await stopAutomation(p.id, "Prospect replied");
    await activity({ prospectId: p.id, institutionId: p.institutionId, type: "reply", summary: `Reply received: ${g.subject}`, createdAt: g.date });
    await notify({ type: "reply", title: `${p.firstName} ${p.lastName}`.trim() + " replied", href: `/prospects/${p.id}`, dedupeKey: `reply:${g.id}` });
  }
  return true;
}

/** Reads mail that arrived since the last sync. Throws on failure so follow-ups can be held back. */
export async function syncInbox(): Promise<number> {
  const started = Date.now();
  const last = await getValue<number>("gmail_synced_at");
  const after = Math.floor((last ? last - 10 * 60000 : started - 30 * 864e5) / 1000);
  let stored = 0;
  await withGoogle(async (t, account) => {
    let page: string | undefined;
    const found: { id: string; threadId: string }[] = [];
    do {
      const r = await google.listMessages(t, `after:${after} -in:drafts -in:chats`, page);
      found.push(...r.ids);
      page = r.next;
    } while (page && found.length < 5000);
    // Oldest first, so replies are read after the message they answer.
    found.reverse();
    const known = new Set<string>();
    for (let i = 0; i < found.length; i += 500) {
      const ids = found.slice(i, i + 500).map((f) => f.id);
      (await db.select({ id: emailMessages.gmailMessageId }).from(emailMessages).where(inArray(emailMessages.gmailMessageId, ids))).forEach((r) => known.add(r.id!));
    }
    const fresh = found.filter((f) => !known.has(f.id));
    for (let i = 0; i < fresh.length; i += 5) {
      const metas = await Promise.all(fresh.slice(i, i + 5).map((f) => google.getMessage(t, f.id, "metadata")));
      for (const m of metas) {
        // Headers first: message bodies are only downloaded for known prospects.
        const parties = [m.from, ...m.to];
        const [hit] = await db.select({ id: prospects.id }).from(prospects).where(inArray(prospects.email, parties)).limit(1);
        const [thread] = hit ? [hit] : await db.select({ id: emailMessages.id }).from(emailMessages).where(eq(emailMessages.gmailThreadId, m.threadId)).limit(1);
        if (thread && (await ingest(await google.getMessage(t, m.id, "full"), account))) stored++;
      }
    }
  });
  await setValue("gmail_synced_at", started);
  return stored;
}

export async function conversations(opts: { prospectId?: string; q?: string; repliesOnly?: boolean }) {
  const rows = await db.select({
    id: emailMessages.id, prospectId: prospects.id, firstName: prospects.firstName, lastName: prospects.lastName, subject: emailMessages.subject, body: emailMessages.body,
    direction: emailMessages.direction, status: emailMessages.status, sentAt: emailMessages.sentAt, autoReply: emailMessages.autoReply,
  }).from(emailMessages).innerJoin(prospects, eq(prospects.id, emailMessages.prospectId)).where(and(
    inArray(emailMessages.id, sql`(select distinct on (prospect_id) id from email_messages where status in ('sent','received','bounced','uncertain') order by prospect_id, sent_at desc nulls first)`),
    isNull(prospects.archivedAt),
    opts.repliesOnly ? isNotNull(prospects.repliedAt) : undefined,
    opts.q ? or(sql`${prospects.firstName} || ' ' || ${prospects.lastName} ilike ${`%${opts.q}%`}`, sql`${emailMessages.subject} ilike ${`%${opts.q}%`}`) : undefined,
  )).orderBy(sql`${emailMessages.sentAt} desc nulls first`).limit(200);
  return rows.map((r) => ({ ...r, body: r.body.slice(0, 200) }));
}
