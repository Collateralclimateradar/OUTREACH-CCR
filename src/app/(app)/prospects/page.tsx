"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { CsvImport, ProspectForm } from "@/components/forms";
import { Button, Empty, Input, LinkButton, Loaded, PageHeader, Panel, Select, Status, Table, useAction } from "@/components/ui";
import { ago, api, fullName, query, useApi, useDebounced } from "@/lib/client";
import { PRIORITIES, SENIORITIES, STAGES, stageLabel } from "@/lib/domain";

const blank = { q: "", stage: "", emailStatus: "", contact: "", priority: "", title: "", department: "", seniority: "", country: "", archived: false };
export default function Page() { return <Suspense><Prospects /></Suspense>; }

function Prospects() {
  const sp = useSearchParams(), router = useRouter();
  const [f, setF] = useState({ ...blank, stage: sp.get("stage") ?? "", emailStatus: sp.get("emailStatus") ?? "" });
  const [page, setPage] = useState(1), [more, setMore] = useState(false), [add, setAdd] = useState(false), [csv, setCsv] = useState(false), [ids, setIds] = useState<Set<string>>(new Set());
  const set = (v: Partial<typeof blank>) => { setF((o) => ({ ...o, ...v })); setPage(1); };
  useEffect(() => { set({ stage: sp.get("stage") ?? "", emailStatus: sp.get("emailStatus") ?? "" }); }, [sp]);
  const r = useApi<any>(`/prospects${query({ ...useDebounced(f), page })}`);
  const { run, busy } = useAction();
  const toggle = (id: string) => setIds((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const campaign = () => run(async () => { const c = await api("/campaigns", "POST", { name: "New campaign", recipientIds: [...ids] }); router.push(`/campaigns/${c.id}`); });
  const filtered = Object.entries(f).some(([, v]) => v);
  return <>
    <PageHeader title="Prospects"><Button onClick={() => setCsv(true)}>Import CSV</Button><Button onClick={() => setAdd(true)}>Add prospect</Button><LinkButton href="/discover" variant="primary">Find prospects</LinkButton></PageHeader>
    <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Input aria-label="Search prospects" type="search" placeholder="Name, email, title or bank" className="col-span-2 lg:col-span-1" value={f.q} onChange={(e) => set({ q: e.target.value })} />
      <Select aria-label="Stage" blank="Any stage" value={f.stage} onChange={(e) => set({ stage: e.target.value })} options={STAGES.map((s) => [s.id, s.label] as const)} />
      <Select aria-label="Email status" blank="Any email status" value={f.emailStatus} onChange={(e) => set({ emailStatus: e.target.value })} options={[["verified", "Verified"], ["risky", "Uncertain"], ["unverified", "Not verified"], ["invalid", "Invalid"]]} />
      <Select aria-label="Contact details" blank="Any contact details" value={f.contact} onChange={(e) => set({ contact: e.target.value })} options={[["email", "Has email"], ["phone", "Has phone"], ["none", "Neither yet"]]} />
      <Button aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Fewer filters" : "More filters"}</Button>
      {more && <><Input aria-label="Job title" placeholder="Job title" value={f.title} onChange={(e) => set({ title: e.target.value })} /><Input aria-label="Department" placeholder="Department" value={f.department} onChange={(e) => set({ department: e.target.value })} /><Input aria-label="Country" placeholder="Country" value={f.country} onChange={(e) => set({ country: e.target.value })} />
        <Select aria-label="Seniority" blank="Any seniority" value={f.seniority} onChange={(e) => set({ seniority: e.target.value })} options={SENIORITIES} /><Select aria-label="Priority" blank="Any priority" value={f.priority} onChange={(e) => set({ priority: e.target.value })} options={PRIORITIES} /><Select aria-label="Show" value={f.archived ? "1" : ""} onChange={(e) => set({ archived: !!e.target.value })} options={[["", "Current"], ["1", "Archived"]]} /></>}
    </div>
    {ids.size > 0 && <div className="page-in sticky top-[4.75rem] z-10 mb-4 flex flex-wrap items-center gap-3 rounded-md border border-champagne/50 bg-raised px-4 py-2"><span className="flex-1">{ids.size} selected</span><Button small variant="quiet" onClick={() => setIds(new Set())}>Clear</Button><Button small variant="primary" busy={busy} onClick={campaign}>Create campaign</Button></div>}
    <Panel flush><Loaded from={r}>{(d) => d.rows.length ? <>
      <Table label="Prospects" rows={d.rows as any[]} href={(p) => `/prospects/${p.id}`} select={{ ids, toggle, all: () => setIds((s) => { const on = d.rows.every((x: any) => s.has(x.id)), n = new Set(s); d.rows.forEach((x: any) => (on ? n.delete(x.id) : n.add(x.id))); return n; }) }} columns={[
        { head: "Name", cell: (p) => <>{fullName(p)}<span className="block text-sm font-normal text-silver">{p.jobTitle}</span></> }, { head: "Institution", cell: (p) => p.institution }, { head: "Email", cell: (p) => p.email ? <Status value={p.emailStatus} /> : <span className="text-silver">No email</span> },
        { head: "Stage", cell: (p) => stageLabel(p.stage) }, { head: "Priority", cell: (p) => <Status value={p.priority} /> }, { head: "Last contact", cell: (p) => <span className="text-silver">{ago(p.lastContactedAt)}</span> }]} />
      <div className="flex items-center justify-between gap-4 border-t border-line px-5 py-3 text-silver"><span>{d.total.toLocaleString("en")} {d.total === 1 ? "prospect" : "prospects"}</span>{d.total > d.pageSize && <span className="flex items-center gap-2"><Button small disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button><span className="text-sm">Page {page} of {Math.ceil(d.total / d.pageSize)}</span><Button small disabled={page * d.pageSize >= d.total} onClick={() => setPage(page + 1)}>Next</Button></span>}</div></>
      : filtered ? <Empty title="No prospect matches these filters" action={<Button onClick={() => { setF(blank); setPage(1); }}>Clear filters</Button>} /> : <Empty title="No prospects yet" action={<LinkButton href="/discover" variant="primary">Find prospects</LinkButton>}>Search Apollo or Snov.io, import a CSV, or add someone you already know.</Empty>}</Loaded></Panel>
    <ProspectForm open={add} onClose={() => setAdd(false)} onSaved={r.reload} /><CsvImport kind="prospects" open={csv} onClose={() => setCsv(false)} onSaved={r.reload} />
  </>;
}
