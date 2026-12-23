import { and, desc, eq } from "drizzle-orm";
import { db, institutions, meetings, prospects } from "../db";
import { AppError, notFound } from "../errors";
import { activity } from "../log";
import * as google from "../providers/google";
import { ProviderError } from "../providers/http";
import { googleAccount, withGoogle } from "./integrations";

type Row = typeof meetings.$inferSelect;
type Input = Partial<Pick<Row, "title" | "startsAt" | "endsAt" | "location" | "status" | "notes" | "followUpActions" | "prospectId" | "institutionId">>;

export const list = () => db.select({
  id: meetings.id, title: meetings.title, startsAt: meetings.startsAt, endsAt: meetings.endsAt, location: meetings.location, status: meetings.status, notes: meetings.notes, followUpActions: meetings.followUpActions,
  briefing: meetings.briefing, briefingAt: meetings.briefingAt, googleEventId: meetings.googleEventId, prospectId: meetings.prospectId, institutionId: meetings.institutionId,
  firstName: prospects.firstName, lastName: prospects.lastName, email: prospects.email, institution: institutions.name,
}).from(meetings).leftJoin(prospects, eq(prospects.id, meetings.prospectId)).leftJoin(institutions, eq(institutions.id, meetings.institutionId)).orderBy(desc(meetings.startsAt)).limit(1000);

async function event(m: Row, invite: boolean): Promise<google.CalendarEvent> {
  const [p] = m.prospectId ? await db.select().from(prospects).where(eq(prospects.id, m.prospectId)) : [];
  // Internal notes and briefings never go into the calendar event: guests could read them.
  return { summary: m.title, description: "", location: m.location, start: m.startsAt, end: m.endsAt, attendee: invite && p?.email ? p.email : undefined };
}

export async function create(v: Input & { title: string; startsAt: Date; endsAt: Date }, o: { calendar: boolean; invite: boolean }, userId: string) {
  if (v.endsAt <= v.startsAt) throw new AppError("The meeting must end after it starts.", 422);
  const [p] = v.prospectId ? await db.select().from(prospects).where(eq(prospects.id, v.prospectId)) : [];
  if (v.prospectId && !p) throw notFound("The prospect");
  const [m] = await db.insert(meetings).values({ ...v, institutionId: v.institutionId ?? p?.institutionId ?? null }).returning();
  if (p && ["identified", "contacted", "replied"].includes(p.stage)) await db.update(prospects).set({ stage: "meeting" }).where(eq(prospects.id, p.id));
  await activity({ prospectId: m.prospectId, institutionId: m.institutionId, userId, type: "meeting", summary: `Meeting scheduled: ${m.title}` });
  return { ...m, warning: o.calendar ? await addToCalendar(m, o.invite) : null };
}

/** The meeting is already saved, so a calendar problem is reported rather than thrown. */
async function addToCalendar(m: Row, invite: boolean): Promise<string | null> {
  if (!(await googleAccount())) return "The meeting was saved, but Google Calendar is not connected.";
  // Choosing the ID ourselves makes a repeated request harmless.
  const id = m.id.replaceAll("-", "");
  try {
    const e = await event(m, invite);
    await withGoogle((t) => google.createEvent(t, id, e));
  } catch (e) {
    if (!(e instanceof ProviderError && e.httpStatus === 409)) return `The meeting was saved, but not added to Google Calendar. ${e instanceof AppError ? e.message : ""}`.trim();
  }
  await db.update(meetings).set({ googleEventId: id }).where(eq(meetings.id, m.id));
  return null;
}

export async function update(id: string, v: Input, notifyGuests: boolean, userId: string) {
  const [old] = await db.select().from(meetings).where(eq(meetings.id, id));
  if (!old) throw notFound("The meeting");
  if ((v.endsAt ?? old.endsAt) <= (v.startsAt ?? old.startsAt)) throw new AppError("The meeting must end after it starts.", 422);
  const [m] = await db.update(meetings).set({ ...v, updatedAt: new Date() }).where(eq(meetings.id, id)).returning();
  if (v.status && v.status !== old.status) await activity({ prospectId: m.prospectId, institutionId: m.institutionId, userId, type: "meeting", summary: `Meeting ${v.status.replace("_", " ")}: ${m.title}` });
  let warning: string | null = null;
  const moved = v.title !== undefined || v.startsAt || v.endsAt || v.location !== undefined;
  if (m.googleEventId && (moved || (v.status === "cancelled" && old.status !== "cancelled"))) {
    try {
      if (m.status === "cancelled") {
        await withGoogle((t) => google.deleteEvent(t, m.googleEventId!, notifyGuests));
        await db.update(meetings).set({ googleEventId: null }).where(and(eq(meetings.id, id)));
      } else {
        const e = await event(m, false);
        await withGoogle((t) => google.updateEvent(t, m.googleEventId!, e, notifyGuests));
      }
    } catch (e) {
      warning = `The meeting was saved, but Google Calendar was not updated. ${e instanceof AppError ? e.message : ""}`.trim();
    }
  }
  return { ...m, warning };
}
