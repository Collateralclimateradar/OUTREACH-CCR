"use client";
import Link from "next/link";
import { useState } from "react";
import { DailyChart, PipelineDial } from "@/components/charts";
import { Counter, Empty, LinkButton, Loaded, Button, Notice, PageHeader, Panel, Status, useAction } from "@/components/ui";
import { useMe } from "@/components/Shell";
import { ago, api, showDate, showTime, useApi } from "@/lib/client";

export default function Dashboard() {
  const d = useApi("/dashboard");
  const me = useMe();
  return <><PageHeader title="Command center"><LinkButton href="/discover" variant="primary">Find prospects</LinkButton></PageHeader><Loaded from={d} rows={9}>{(x) => <Body d={x} gmail={me ? !!me.gmail : true} reload={d.reload} />}</Loaded></>;
}

function Body({ d, gmail, reload }: { d: any; gmail: boolean; reload: () => void }) {
  const t = d.totals;
  const groups: [string, [string, number, string, string?][]][] = [
    ["Market", [["Prospects", t.prospects, "/prospects"], ["Reachable contacts", t.contacts, "/prospects"], ["Verified emails", t.verified, "/prospects?emailStatus=verified"], ["Banks in the pipeline", t.banks, "/banks"]]],
    ["Outreach", [["Emails sent", t.sent, "/inbox"], ["Replies", t.replies, "/inbox?replies=1"], ["Bounced", t.bounced, "/prospects?emailStatus=invalid"], ["Active campaigns", t.campaigns, "/campaigns"]]],
    ["Next steps", [["Need attention", t.attention, "#attention"], ["Follow-ups pending", t.followups, "/follow-ups"], ["Meetings ahead", t.meetings_upcoming, "/meetings"], ["Meetings completed", t.meetings_done, "/meetings?show=past"]]],
  ];
  return (
    <div className="space-y-6">
      {!gmail && <Notice>Gmail is not connected, so emails cannot be sent and replies cannot be read. <Link className="text-champagne underline underline-offset-4" href="/settings">Connect it in Settings</Link></Notice>}
      <Briefing d={d} reload={reload} />
      <section aria-label="Totals" className="grid gap-x-10 gap-y-8 border-y border-line py-7 lg:grid-cols-3">{groups.map(([name, items]) => <div key={name}><h2 className="font-serif text-lg text-silver">{name}</h2><ul className="mt-2 grid grid-cols-2 gap-x-6">{items.map(([l, n, href]) => <li key={l}><Link href={href} className="group block py-2"><span className="block font-serif text-4xl transition-colors group-hover:text-champagne"><Counter value={n} /></span><span className="text-[.95rem] text-silver">{l}</span></Link></li>)}</ul></div>)}</section>
      <p className="!mt-3 text-sm text-silver">Gmail does not report delivery, so delivered emails are not counted. Bounces are.</p>
      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Pipeline"><PipelineDial rows={d.pipeline} /></Panel>
        <Panel title="Outreach, last 30 days"><DailyChart data={d.activity} series={[{ key: "sent", label: "Emails sent" }, { key: "replies", label: "Replies" }]} empty="Sent emails and replies will be charted here once outreach begins." /></Panel>
        <div id="attention" className="scroll-mt-24"><Panel title="Needs your attention" flush className="h-full">{d.attention.length ? <ul className="divide-y divide-line">{d.attention.map((p: any) => <Row key={p.id} href={`/prospects/${p.id}`} title={p.name} sub={p.institution} end={p.reason} />)}</ul> : <Empty title="Nothing is waiting on you" />}</Panel></div>
        <Panel title="Upcoming follow-ups" flush action={<LinkButton small variant="quiet" href="/follow-ups">See all</LinkButton>}>{d.upcoming.length ? <ul className="divide-y divide-line">{d.upcoming.map((f: any) => <Row key={f.id} href="/follow-ups" title={f.name} sub={f.nextAction} end={new Date(f.dueAt) < new Date() ? <span className="text-warn">Due {showDate(f.dueAt)}</span> : showDate(f.dueAt)} />)}</ul> : <Empty title="No follow-ups planned">They appear here after a campaign, or when you add one to a prospect.</Empty>}</Panel>
        <Panel title="Recent replies" flush action={<LinkButton small variant="quiet" href="/inbox?replies=1">See all</LinkButton>}>{d.replies.length ? <ul className="divide-y divide-line">{d.replies.map((r: any) => <Row key={r.id} href={`/prospects/${r.prospectId}`} title={r.name} sub={r.body} end={ago(r.sentAt)} />)}</ul> : <Empty title="No replies yet" />}</Panel>
        <Panel title="Campaign performance" flush action={<LinkButton small variant="quiet" href="/campaigns">See all</LinkButton>}>{d.campaigns.length ? <ul className="divide-y divide-line">{d.campaigns.map((c: any) => <Row key={c.id} href={`/campaigns/${c.id}`} title={c.name} sub={`${c.replied} of ${c.sent} replied`} end={<Status value={c.status} />} />)}</ul> : <Empty title="No campaigns launched" />}</Panel>
        <Panel title="Recent activity" flush className="xl:col-span-2">{d.recent.length ? <ul className="divide-y divide-line">{d.recent.map((a: any) => <Row key={a.id} href={a.prospectId ? `/prospects/${a.prospectId}` : undefined} title={a.summary} sub={a.name} end={ago(a.createdAt)} />)}</ul> : <Empty title="Start with your market" action={<LinkButton href="/banks">Open the banks directory</LinkButton>}>Load the UAE banking directory, then look for the people who own credit and climate risk.</Empty>}</Panel>
      </div>
    </div>
  );
}

const Row = ({ href, title, sub, end }: { href?: string; title: React.ReactNode; sub?: React.ReactNode; end?: React.ReactNode }) => {
  const inner = <><span className="min-w-0 flex-1"><span className="block truncate">{title}</span>{sub && <span className="block truncate text-sm text-silver">{sub}</span>}</span><span className="shrink-0 text-right text-sm text-silver">{end}</span></>;
  const c = "flex min-h-14 items-center gap-4 px-5 py-2.5";
  return <li>{href ? <Link href={href} className={`${c} transition-colors hover:bg-raised/60`}>{inner}</Link> : <div className={c}>{inner}</div>}</li>;
};

function Briefing({ d, reload }: { d: any; reload: () => void }) {
  const { run, busy } = useAction();
  const [b, setB] = useState(d.briefing);
  const make = () => run(async () => { setB(await api("/ai/briefing", "POST")); reload(); });
  return (
    <Panel title="Today's briefing" action={d.aiReady ? <Button small busy={busy} onClick={make}>{b ? "Refresh" : "Write briefing"}</Button> : <LinkButton small href="/settings">Connect the assistant</LinkButton>}>
      {b ? <><p className="max-w-[75ch] whitespace-pre-line leading-relaxed">{b.text}</p><p className="mt-3 text-sm text-silver">Written by the assistant from your records at {showTime(b.at)}</p></> : <p className="text-silver">{d.aiReady ? "The assistant reads your pipeline, replies and follow-ups, and suggests where to spend the day." : "Connect an AI provider to get a short daily summary of your pipeline."}</p>}
    </Panel>
  );
}
