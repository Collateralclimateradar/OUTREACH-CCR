"use client";
import { useState } from "react";
import { DailyChart, PipelineDial } from "@/components/charts";
import { Empty, Loaded, PageHeader, Panel, Status, Table, Tabs } from "@/components/ui";
import { useApi } from "@/lib/client";

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "No data yet");
const SOURCE: Record<string, string> = { apollo: "Apollo", snov: "Snov.io", csv: "Imported file", manual: "Added by hand" };
export default function Analytics() {
  const [days, setDays] = useState<"7" | "30" | "90" | "365">("30");
  const r = useApi<any>(`/analytics?days=${days}`);
  return <>
    <PageHeader title="Analytics" /><div className="mb-6"><Tabs label="Period" value={days} onChange={setDays} items={[["7", "7 days"], ["30", "30 days"], ["90", "90 days"], ["365", "12 months"]]} /></div>
    <Loaded from={r} rows={9}>{(d) => { const c = d.conversion; return <div className="space-y-6">
      <dl className="grid gap-x-8 gap-y-6 border-y border-line py-7 sm:grid-cols-2 xl:grid-cols-4">{[["Reply rate", pct(c.replied, c.contacted), `${c.replied} of ${c.contacted} people emailed`], ["Meeting conversion", pct(c.met, c.contacted), `${c.met} of ${c.contacted} people emailed`], ["Follow-ups that got a reply", pct(c.followUpsReplied, c.followUpsSent), `${c.followUpsReplied} of ${c.followUpsSent} follow-ups`], ["Bounce rate", pct(c.bounced, c.sent), `${c.bounced} of ${c.sent} emails`]].map(([l, v, s]) => <div key={l}><dt className="text-silver">{l}</dt><dd className={v === "No data yet" ? "mt-1 font-serif text-2xl text-silver" : "font-serif text-4xl"}>{v}</dd><dd className="text-sm text-silver">{s}</dd></div>)}</dl>
      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Emails and replies"><DailyChart data={d.daily} series={[{ key: "sent", label: "Emails sent" }, { key: "replies", label: "Replies" }]} empty="No email activity in this period." /></Panel>
        <Panel title="New prospects and meetings"><DailyChart kind="bar" data={d.daily} series={[{ key: "prospects", label: "New prospects" }, { key: "meetings", label: "Meetings" }]} empty="No new prospects or meetings in this period." /></Panel>
        <Panel title="Pipeline today"><PipelineDial rows={d.pipeline} /></Panel>
        <Panel title="Contact discovery" flush>{d.sources.length ? <Table label="Contact discovery by source" rows={d.sources.map((s: any) => ({ ...s, id: s.source }))} columns={[{ head: "Source", cell: (s: any) => SOURCE[s.source] ?? s.source }, { head: "Prospects", cell: (s: any) => s.prospects }, { head: "With email", cell: (s: any) => `${s.withEmail} (${pct(s.withEmail, s.prospects)})` }, { head: "Verified", cell: (s: any) => s.verified }]} /> : <Empty title="No prospects added in this period" />}</Panel>
        <Panel title="Campaigns, all time" flush className="xl:col-span-2">{d.campaigns.length ? <Table label="Campaign results" rows={d.campaigns} href={(x: any) => `/campaigns/${x.id}`} columns={[{ head: "Campaign", cell: (x: any) => x.name }, { head: "Status", cell: (x: any) => <Status value={x.status} /> }, { head: "Sent", cell: (x: any) => x.sent }, { head: "Replied", cell: (x: any) => `${x.replied}${x.sent ? ` (${pct(x.replied, x.sent)})` : ""}` }, { head: "Bounced", cell: (x: any) => x.bounced }]} /> : <Empty title="No campaigns launched" />}</Panel>
      </div>
      <Panel title="How these are measured"><ul className="max-w-[75ch] list-disc space-y-1.5 pl-5 text-silver"><li>Everything here is counted from your own records. Nothing is estimated.</li><li>Replies are messages found in Gmail after an email was sent. Automatic replies are not counted.</li><li>Delivery is not available, because Gmail does not report it. Bounces are counted when Gmail receives a rejection.</li><li>Opens and clicks are not tracked. CCR Outreach adds no tracking to your emails.</li></ul></Panel>
    </div>; }}</Loaded>
  </>;
}
