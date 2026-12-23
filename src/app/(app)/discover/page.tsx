"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Badge, Button, cx, Empty, Field, Input, Loading, Notice, PageHeader, Panel, Select, Table, Tabs, useAction, useToast } from "@/components/ui";
import { api, useApi } from "@/lib/client";
import { SENIORITIES, TARGET_TITLES } from "@/lib/domain";

type P = "apollo" | "snov";
export default function Page() { return <Suspense><Discover /></Suspense>; }

function Discover() {
  const sp = useSearchParams();
  const conn = useApi<any>("/integrations"), banks = useApi<any[]>("/institutions");
  const [mode, setMode] = useState<"people" | "companies">("people"), [provider, setProvider] = useState<P>("apollo");
  const [titles, setTitles] = useState<string[]>(["Chief Risk Officer"]), [custom, setCustom] = useState("");
  const [f, setF] = useState({ institution: sp.get("institution") ?? "", domain: sp.get("domain") ?? "", country: sp.get("institution") ? "" : "United Arab Emirates", department: "", seniority: "", emailStatus: "", name: "", keyword: "banking" });
  const [res, setRes] = useState<any>(null), [picked, setPicked] = useState<Set<string>>(new Set()), [saved, setSaved] = useState<Map<string, string>>(new Map());
  const { run, busy } = useAction();
  const saving = useAction();
  const toast = useToast();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const ready = (p: P) => ["connected", "configured", "error"].includes(conn.data?.[p]?.status);
  useEffect(() => { if (conn.data && !ready("apollo") && ready("snov")) setProvider("snov"); }, [conn.data]); // eslint-disable-line
  const set = (v: Partial<typeof f>) => setF((o) => ({ ...o, ...v }));
  const keyOf = (r: any, i: number) => r.externalId || `row-${i}`;

  const search = (page: number) => run(async () => {
    setPicked(new Set()); setRes(null);
    if (mode === "companies") { const d = await api("/discovery/companies", "POST", { name: f.name || undefined, country: f.country || undefined, keyword: f.keyword || undefined, page }); setRes({ ...d, mode }); return; }
    const body = { provider, titles, seniorities: f.seniority ? [f.seniority] : [], department: f.department || undefined, country: f.country || undefined, institution: f.institution || undefined, domain: f.domain || undefined, emailStatus: provider === "apollo" && f.emailStatus ? f.emailStatus : undefined, page };
    let d = await api("/discovery/people", "POST", body);
    // Snov.io can need longer than one request; keep asking about the same task.
    for (let i = 0; d.pending && i < 6 && alive.current; i++) d = await api("/discovery/people", "POST", { ...body, resume: d.pending });
    if (d.pending) throw new Error("Snov.io is taking longer than usual. Try this search again in a few minutes.");
    setRes({ ...d, mode });
  });
  const rows: any[] = (res?.results ?? []).map((r: any, i: number) => ({ ...r, id: keyOf(r, i) }));
  const savePeople = (list: any[]) => saving.run(async () => { const x = await api("/discovery/import-people", "POST", { people: list.map(({ id: _id, ...r }) => r) }); setSaved((m) => { const n = new Map(m); list.forEach((r, i) => n.set(r.id, `/prospects/${x.ids[i]}`)); return n; }); setPicked(new Set()); toast(`${x.created} added${x.merged ? `, ${x.merged} already in your records` : ""}`); });
  const saveCompany = ({ id, ...c }: any) => saving.run(async () => { const x = await api("/discovery/import-company", "POST", c); setSaved((m) => new Map(m).set(id, `/banks/${x.id}`)); void banks.reload(); }, "Institution saved");
  const needs = mode === "companies" ? "apollo" : provider, blocked = conn.data && !ready(needs);

  return <>
    <PageHeader title="Lead intelligence" />
    <div className="mb-6"><Tabs label="Search for" value={mode} onChange={(m) => { setMode(m); setRes(null); }} items={[["people", "Decision-makers"], ["companies", "Institutions"]]} /></div>
    <div className="grid items-start gap-6 xl:grid-cols-[22rem_1fr]">
      <Panel><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void search(1); }}>
        {mode === "people" ? <>
          <fieldset><legend className="mb-1.5 text-sm text-silver">Search with</legend><div className="grid grid-cols-2 gap-2">{(["apollo", "snov"] as const).map((p) => <label key={p} className={cx("flex min-h-12 cursor-pointer flex-col justify-center rounded-[4px] border px-3 py-1.5 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-champagne", provider === p ? "border-champagne" : "border-edge text-silver")}><input type="radio" name="provider" className="sr-only" checked={provider === p} onChange={() => { setProvider(p); setRes(null); }} />{p === "apollo" ? "Apollo" : "Snov.io"}<span className="text-xs text-silver">{conn.data ? (ready(p) ? "Connected" : "Not connected") : " "}</span></label>)}</div></fieldset>
          <Field label="Institution"><Input list="bank-list" placeholder="Any institution" value={f.institution} onChange={(e) => { const b = banks.data?.find((x) => x.name === e.target.value); set({ institution: e.target.value, domain: b?.domain ?? "" }); }} /><datalist id="bank-list">{banks.data?.map((b) => <option key={b.id} value={b.name} />)}</datalist></Field>
          <Field label="Company domain" hint={provider === "snov" ? "Required for Snov.io." : undefined}><Input placeholder="bank.ae" required={provider === "snov"} value={f.domain} onChange={(e) => set({ domain: e.target.value })} /></Field>
          <fieldset><legend className="mb-1.5 text-sm text-silver">Positions</legend><div className="flex flex-wrap gap-1.5">{[...new Set([...TARGET_TITLES, ...titles])].map((t) => { const on = titles.includes(t); return <button key={t} type="button" aria-pressed={on} onClick={() => setTitles(on ? titles.filter((x) => x !== t) : [...titles, t])} className={cx("min-h-9 rounded-full border px-3 text-sm transition-colors lg:min-h-8", on ? "border-champagne text-champagne" : "border-line text-silver hover:border-edge hover:text-platinum")}>{t}</button>; })}</div>
            <div className="mt-2 flex gap-2"><Input aria-label="Another position" placeholder="Another position" value={custom} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && custom.trim()) { e.preventDefault(); setTitles([...new Set([...titles, custom.trim()])]); setCustom(""); } }} /><Button disabled={!custom.trim()} onClick={() => { setTitles([...new Set([...titles, custom.trim()])]); setCustom(""); }}>Add</Button></div></fieldset>
          {provider === "apollo" ? <div className="grid grid-cols-2 gap-3"><Field label="Country"><Input value={f.country} onChange={(e) => set({ country: e.target.value })} /></Field><Field label="Seniority"><Select blank="Any" value={f.seniority} onChange={(e) => set({ seniority: e.target.value })} options={SENIORITIES} /></Field><Field label="Department"><Input value={f.department} onChange={(e) => set({ department: e.target.value })} /></Field><Field label="Email"><Select blank="Any" value={f.emailStatus} onChange={(e) => set({ emailStatus: e.target.value })} options={[["verified", "Verified"], ["unverified", "Not verified"], ["likely to engage", "Likely to engage"], ["unavailable", "Unavailable"]]} /></Field></div>
            : <p className="text-sm text-silver">Snov.io filters by domain and position only.</p>}
        </> : <><Field label="Name"><Input value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field><Field label="Country"><Input value={f.country} onChange={(e) => set({ country: e.target.value })} /></Field><Field label="Keyword"><Input value={f.keyword} onChange={(e) => set({ keyword: e.target.value })} /></Field><p className="text-sm text-silver">Institution search uses Apollo and may use credits. Snov.io has no equivalent.</p></>}
        {blocked && <Notice>{needs === "apollo" ? "Apollo" : "Snov.io"} is not connected. <Link href="/settings" className="text-champagne underline underline-offset-4">Connect it in Settings</Link></Notice>}
        <Button type="submit" variant="primary" className="w-full" busy={busy} disabled={!!blocked}>Search</Button>
      </form></Panel>
      <div className="min-w-0 space-y-4">
        {res?.notices?.map((n: string) => <p key={n} className="text-sm text-silver">{n}</p>)}
        {picked.size > 0 && <div className="page-in sticky top-[4.75rem] z-10 flex items-center gap-3 rounded-md border border-champagne/50 bg-raised px-4 py-2"><span className="flex-1">{picked.size} selected</span><Button small variant="primary" busy={saving.busy} onClick={() => savePeople(rows.filter((r) => picked.has(r.id)))}>Add to prospects</Button></div>}
        <Panel flush>{busy ? <Loading rows={7} /> : !res ? <Empty title="Who should hear about CCR?">Choose where to look and which positions matter. Results come straight from the provider, and nothing is saved until you add it.</Empty> : !rows.length ? <Empty title="No matches">Try fewer positions, or remove a filter.</Empty> : <>
          {res.mode === "people" ? <Table label="People found" rows={rows} select={{ ids: picked, toggle: (id) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; }), all: () => setPicked((s) => (rows.every((r) => s.has(r.id)) ? new Set() : new Set(rows.map((r) => r.id)))) }} columns={[
            { head: "Name", cell: (r) => <><span className="font-medium">{r.firstName} {r.lastName}</span><span className="block text-sm text-silver">{r.jobTitle}</span></> }, { head: "Institution", cell: (r) => r.institution.name || r.institution.domain },
            { head: "Email", cell: (r) => r.email ?? <span className="text-silver">{r.hasEmail === true ? "Available on enrichment" : r.hasEmail === false ? "None" : "Unknown until enriched"}</span> }, { head: "Phone", cell: (r) => <span className="text-silver">{r.phone || (r.hasPhone === true ? "May be available" : r.hasPhone === false ? "None" : "Unknown")}</span> },
            { head: "Record", cell: (r) => saved.has(r.id) ? <Link className="text-champagne" href={saved.get(r.id)!}>Open prospect</Link> : <Button small busy={saving.busy} onClick={() => savePeople([r])}>Add</Button> }]} />
            : <Table label="Institutions found" rows={rows} columns={[{ head: "Name", cell: (r) => <><span className="font-medium">{r.name}</span><span className="block text-sm text-silver">{r.domain}</span></> }, { head: "Location", cell: (r) => r.headquarters || r.country }, { head: "Source", cell: () => <Badge>Apollo</Badge> }, { head: "Record", cell: (r) => saved.has(r.id) ? <Link className="text-champagne" href={saved.get(r.id)!}>Open institution</Link> : <Button small busy={saving.busy} onClick={() => saveCompany(r)}>Save</Button> }]} />}
          <div className="flex items-center justify-between border-t border-line px-5 py-3 text-silver"><span>{res.total !== null ? `${res.total.toLocaleString("en")} found` : `Page ${res.page}`}</span><span className="flex gap-2"><Button small disabled={res.page === 1} onClick={() => search(res.page - 1)}>Previous</Button><Button small disabled={!res.hasMore} onClick={() => search(res.page + 1)}>Next</Button></span></div></>}</Panel>
      </div>
    </div>
  </>;
}
