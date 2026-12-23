import { sql, type SQL } from "drizzle-orm";
import { db } from "../db";
import { getSettings } from "./settings";
import { STAGES } from "@/lib/domain";

const q = async <T = Record<string, unknown>>(s: SQL) => (await db.execute(s)).rows as T[];
const REPLY = sql`r.direction = 'in' and r.status = 'received' and not r.auto_reply`;
const OUT = sql`m.direction = 'out' and m.status in ('sent','bounced')`;

export async function pipeline() {
  const rows = await q<{ stage: string; n: number; banks: number }>(sql`select stage, count(*)::int n, count(distinct institution_id)::int banks from prospects where archived_at is null group by stage`);
  return STAGES.map((s) => ({ stage: s.id, label: s.label, prospects: rows.find((r) => r.stage === s.id)?.n ?? 0, banks: rows.find((r) => r.stage === s.id)?.banks ?? 0 }));
}

async function series(days: number) {
  const tz = (await getSettings()).timezone;
  return q<{ day: string; sent: number; replies: number; prospects: number; meetings: number }>(sql`
    with days as (select generate_series((now() at time zone ${tz})::date - ${days - 1}::int, (now() at time zone ${tz})::date, '1 day')::date d)
    select to_char(d, 'YYYY-MM-DD') as day,
      (select count(*)::int from email_messages m where ${OUT} and (m.sent_at at time zone ${tz})::date = d) sent,
      (select count(*)::int from email_messages r where ${REPLY} and (r.sent_at at time zone ${tz})::date = d) replies,
      (select count(*)::int from prospects p where (p.created_at at time zone ${tz})::date = d) prospects,
      (select count(*)::int from meetings t where t.status <> 'cancelled' and (t.starts_at at time zone ${tz})::date = d) meetings
    from days order by d`);
}

export async function dashboard() {
  const [[totals], stages, activity, recent, upcoming, replies, camps, attention] = await Promise.all([
    q<Record<string, number>>(sql`select
      (select count(*)::int from prospects where archived_at is null) prospects,
      (select count(*)::int from prospects where archived_at is null and (email is not null or phone <> '')) contacts,
      (select count(*)::int from prospects where archived_at is null and email_status = 'verified') verified,
      (select count(distinct institution_id)::int from prospects where archived_at is null and stage not in ('identified','lost')) banks,
      (select count(*)::int from email_messages m where ${OUT}) sent,
      (select count(*)::int from email_messages where status = 'bounced') bounced,
      (select count(*)::int from email_messages r where ${REPLY}) replies,
      (select count(*)::int from follow_ups where status = 'pending') followups,
      (select count(*)::int from meetings where status = 'scheduled' and ends_at >= now()) meetings_upcoming,
      (select count(*)::int from meetings where status = 'completed') meetings_done,
      (select count(*)::int from campaigns where status in ('active','scheduled')) campaigns`),
    pipeline(), series(30),
    q(sql`select a.id, a.type, a.summary, a.created_at "createdAt", a.prospect_id "prospectId", trim(p.first_name || ' ' || p.last_name) name from activities a left join prospects p on p.id = a.prospect_id order by a.created_at desc limit 8`),
    q(sql`select f.id, f.due_at "dueAt", f.priority, f.next_action "nextAction", f.approved_at "approvedAt", p.id "prospectId", trim(p.first_name || ' ' || p.last_name) name, i.name institution
      from follow_ups f join prospects p on p.id = f.prospect_id left join institutions i on i.id = p.institution_id where f.status = 'pending' order by f.due_at limit 6`),
    q(sql`select r.id, r.subject, left(r.body, 160) body, r.sent_at "sentAt", p.id "prospectId", trim(p.first_name || ' ' || p.last_name) name from email_messages r join prospects p on p.id = r.prospect_id where ${REPLY} order by r.sent_at desc limit 5`),
    campaignPerformance(5), needsAttention(),
  ]);
  return { totals: { ...totals, attention: attention.length }, pipeline: stages, activity, recent, upcoming, replies, campaigns: camps, attention: attention.slice(0, 8) };
}

/** Prospects where the next move is ours. */
export const needsAttention = () => q<{ id: string; name: string; reason: string; institution: string | null }>(sql`
  select p.id, trim(p.first_name || ' ' || p.last_name) name, i.name institution, case
    when exists (select 1 from email_messages m where m.prospect_id = p.id and m.status = 'uncertain') then 'An email may not have been sent'
    when p.replied_at is not null and (p.last_contacted_at is null or p.replied_at > p.last_contacted_at) then 'Waiting for your answer'
    when p.email_status = 'invalid' then 'Needs a working email address'
    else 'Follow-up is overdue' end reason
  from prospects p left join institutions i on i.id = p.institution_id
  where p.archived_at is null and p.stage not in ('won','lost') and (
    exists (select 1 from email_messages m where m.prospect_id = p.id and m.status = 'uncertain')
    or (p.replied_at is not null and (p.last_contacted_at is null or p.replied_at > p.last_contacted_at))
    or (p.email_status = 'invalid' and p.email is not null)
    or exists (select 1 from follow_ups f where f.prospect_id = p.id and f.status = 'pending' and f.approved_at is null and f.due_at < now()))
  order by p.replied_at desc nulls last limit 200`);

export const campaignPerformance = (limit = 50) => q<{ id: string; name: string; status: string; sent: number; replied: number; bounced: number }>(sql`
  select c.id, c.name, c.status,
    count(m.id) filter (where m.status in ('sent','bounced'))::int sent, count(m.id) filter (where m.status = 'bounced')::int bounced,
    count(m.id) filter (where m.status = 'sent' and exists (select 1 from email_messages r where r.prospect_id = m.prospect_id and ${REPLY} and r.sent_at > m.sent_at))::int replied
  from campaigns c left join email_messages m on m.campaign_id = c.id and m.kind = 'campaign'
  where c.status <> 'draft' group by c.id order by c.created_at desc limit ${limit}`);

export async function report(days: number) {
  const since = sql`now() - make_interval(days => ${days}::int)`;
  const [daily, stages, sources, camps, [r]] = await Promise.all([
    series(days), pipeline(),
    q(sql`select source, count(*)::int prospects, count(email)::int "withEmail", count(*) filter (where email_status = 'verified')::int verified from prospects where archived_at is null and created_at >= ${since} group by source order by 2 desc`),
    campaignPerformance(),
    q<Record<string, number>>(sql`select
      (select count(distinct m.prospect_id)::int from email_messages m where ${OUT} and m.sent_at >= ${since}) contacted,
      (select count(distinct m.prospect_id)::int from email_messages m where ${OUT} and m.sent_at >= ${since} and exists (select 1 from email_messages r where r.prospect_id = m.prospect_id and ${REPLY} and r.sent_at > m.sent_at)) replied,
      (select count(distinct m.prospect_id)::int from email_messages m where ${OUT} and m.sent_at >= ${since} and exists (select 1 from meetings t where t.prospect_id = m.prospect_id and t.status in ('scheduled','completed') and t.created_at > m.sent_at)) met,
      (select count(*)::int from email_messages m where m.kind = 'follow_up' and ${OUT} and m.sent_at >= ${since}) "followUpsSent",
      (select count(*)::int from email_messages m where m.kind = 'follow_up' and ${OUT} and m.sent_at >= ${since} and exists (select 1 from email_messages r where r.prospect_id = m.prospect_id and ${REPLY} and r.sent_at > m.sent_at)) "followUpsReplied",
      (select count(*)::int from email_messages m where ${OUT} and m.sent_at >= ${since}) sent,
      (select count(*)::int from email_messages m where m.status = 'bounced' and m.sent_at >= ${since}) bounced`),
  ]);
  return { days, daily, pipeline: stages, sources, campaigns: camps, conversion: r };
}
