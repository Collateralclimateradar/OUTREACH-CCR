"use client";
import { useState } from "react";
import { BankForm, CsvImport } from "@/components/forms";
import { Badge, Button, Empty, Input, Loaded, PageHeader, Panel, Select, Table, useAction, useToast } from "@/components/ui";
import { ago, api, query, useApi, useDebounced } from "@/lib/client";
import { INSTITUTION_TYPES, RELATIONSHIPS } from "@/lib/domain";

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
export default function Banks() {
  const [f, setF] = useState({ q: "", country: "", type: "", relationship: "", archived: false });
  const [add, setAdd] = useState(false), [csv, setCsv] = useState(false);
  const r = useApi<any[]>(`/institutions${query(useDebounced(f))}`);
  const { run, busy } = useAction();
  const toast = useToast();
  const uae = () => run(async () => { const x = await api("/institutions/import-uae", "POST"); toast(x.added ? `${x.added} banks added` : "The UAE directory is already loaded"); await r.reload(); });
  const filtered = !!(f.q || f.country || f.type || f.relationship || f.archived);
  return <>
    <PageHeader title="Banks"><Button busy={busy} onClick={uae}>Load UAE directory</Button><Button onClick={() => setCsv(true)}>Import CSV</Button><Button variant="primary" onClick={() => setAdd(true)}>Add institution</Button></PageHeader>
    <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Input aria-label="Search banks" type="search" placeholder="Name, domain or city" className="col-span-2 lg:col-span-1" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
      <Input aria-label="Country" placeholder="Any country" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })} />
      <Select aria-label="Type" blank="Any type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} options={INSTITUTION_TYPES.map((t) => [t, t] as const)} />
      <Select aria-label="Relationship" blank="Any relationship" value={f.relationship} onChange={(e) => setF({ ...f, relationship: e.target.value })} options={RELATIONSHIPS} />
      <Select aria-label="Show" value={f.archived ? "1" : ""} onChange={(e) => setF({ ...f, archived: !!e.target.value })} options={[["", "Current"], ["1", "Archived"]]} />
    </div>
    <Panel flush><Loaded from={r}>{(rows) => rows.length ? <Table label="Institutions" rows={rows} href={(b) => `/banks/${b.id}`} columns={[
      { head: "Institution", cell: (b) => <>{b.name}<span className="block text-sm font-normal text-silver">{b.domain}</span></> }, { head: "Type", cell: (b) => b.type }, { head: "Headquarters", cell: (b) => b.headquarters || b.country },
      { head: "Contacts", cell: (b) => b.contacts }, { head: "Relationship", cell: (b) => <Badge tone={b.relationship === "client" ? "good" : b.relationship === "engaged" ? "gold" : "neutral"}>{cap(b.relationship)}</Badge> }, { head: "Last contact", cell: (b) => <span className="text-silver">{ago(b.lastContactedAt)}</span> }]} />
      : filtered ? <Empty title="No institution matches these filters" /> : <Empty title="Your directory is empty" action={<Button variant="primary" busy={busy} onClick={uae}>Load UAE directory</Button>}>Start with 22 UAE banks: names, websites and head offices. Confirm the details before you rely on them. No people are included.</Empty>}</Loaded></Panel>
    <BankForm open={add} onClose={() => setAdd(false)} onSaved={r.reload} /><CsvImport kind="institutions" open={csv} onClose={() => setCsv(false)} onSaved={r.reload} />
  </>;
}
