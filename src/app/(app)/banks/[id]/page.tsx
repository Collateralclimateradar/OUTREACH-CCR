"use client";
import Link from "next/link";
import { use, useState } from "react";
import { BankForm, ProspectForm } from "@/components/forms";
import { Badge, Button, Confirm, Empty, LinkButton, Loaded, PageHeader, Panel, Status, Table } from "@/components/ui";
import { ago, api, fullName, showDateTime, useApi } from "@/lib/client";
import { stageLabel } from "@/lib/domain";

export default function Bank({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const r = useApi<any>(`/institutions/${id}`);
  const [edit, setEdit] = useState(false), [add, setAdd] = useState(false), [arch, setArch] = useState(false);
  return <Loaded from={r} rows={8}>{(b) => <>
    <PageHeader title={b.name} back={{ href: "/banks", label: "banks" }}><LinkButton href={`/discover?${new URLSearchParams({ institution: b.name, domain: b.domain ?? "" })}`} variant="primary">Find decision-makers</LinkButton><Button onClick={() => setEdit(true)}>Edit</Button><Button onClick={() => setArch(true)}>{b.archivedAt ? "Restore" : "Archive"}</Button></PageHeader>
    <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
      <div className="min-w-0 space-y-6">
        <Panel flush title="People" action={<Button small onClick={() => setAdd(true)}>Add person</Button>}>{b.prospects.length ? <Table label="People" rows={b.prospects as any[]} href={(p) => `/prospects/${p.id}`} columns={[{ head: "Name", cell: fullName }, { head: "Position", cell: (p) => p.jobTitle }, { head: "Email", cell: (p) => p.email ? <span className="inline-flex flex-wrap items-center justify-end gap-2 md:justify-start"><span className="break-all">{p.email}</span><Status value={p.emailStatus} /></span> : <span className="text-silver">None yet</span> }, { head: "Stage", cell: (p) => stageLabel(p.stage) }]} /> : <Empty title="No one here yet">Search for risk, credit and sustainability leaders, or add someone you know.</Empty>}</Panel>
        <Panel title="Outreach history" flush>{b.activities.length ? <ul className="divide-y divide-line">{b.activities.map((a: any) => <li key={a.id} className="flex gap-4 px-5 py-3"><span className="min-w-0 flex-1"><span className="whitespace-pre-line break-words">{a.summary}</span>{a.prospectId && <Link className="block text-sm text-silver hover:text-champagne" href={`/prospects/${a.prospectId}`}>{fullName(a)}</Link>}</span><span className="shrink-0 text-sm text-silver">{ago(a.createdAt)}</span></li>)}</ul> : <Empty title="No history yet" />}</Panel>
      </div>
      <div className="space-y-6">
        <Panel title="Profile"><dl className="space-y-3">{([["Relationship", <Badge key="r" tone="gold">{b.relationship[0].toUpperCase() + b.relationship.slice(1)}</Badge>], ["Type", b.type], ["Headquarters", b.headquarters], ["Country", b.country], ["Website", b.website && <a key="w" className="break-all text-champagne underline-offset-4 hover:underline" href={b.website} target="_blank" rel="noreferrer">{b.domain ?? b.website}</a>], ["Switchboard", b.phone && <a key="p" href={`tel:${b.phone}`} className="text-champagne">{b.phone}</a>], ["Departments", b.departments.join(", ")]] as const).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-sm text-silver">{k}</dt><dd>{v}</dd></div>)}</dl></Panel>
        {b.notes && <Panel title="Notes"><p className="whitespace-pre-line break-words">{b.notes}</p></Panel>}
        <Panel title="Campaigns">{b.campaigns.length ? <ul className="space-y-2">{b.campaigns.map((c: any) => <li key={c.id} className="flex justify-between gap-3"><Link className="hover:text-champagne" href={`/campaigns/${c.id}`}>{c.name}</Link><Status value={c.status} /></li>)}</ul> : <p className="text-silver">Not in any campaign.</p>}</Panel>
        <Panel title="Meetings">{b.meetings.length ? <ul className="space-y-3">{b.meetings.map((m: any) => <li key={m.id}><Link href="/meetings" className="hover:text-champagne">{m.title}</Link><span className="block text-sm text-silver">{showDateTime(m.startsAt)}</span></li>)}</ul> : <p className="text-silver">No meetings yet.</p>}</Panel>
      </div>
    </div>
    <BankForm open={edit} onClose={() => setEdit(false)} onSaved={r.reload} value={b} /><ProspectForm open={add} onClose={() => setAdd(false)} onSaved={r.reload} institutionId={b.id} />
    <Confirm open={arch} onClose={() => setArch(false)} title={b.archivedAt ? "Restore this institution?" : "Archive this institution?"} action={b.archivedAt ? "Restore" : "Archive"} onConfirm={async () => { await api(`/institutions/${id}`, "PATCH", { archived: !b.archivedAt }); await r.reload(); }}>{b.archivedAt ? "It returns to the directory." : "It leaves the directory. Its people and history are kept, and you can restore it at any time."}</Confirm>
  </>}</Loaded>;
}
