"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useState } from "react";
import { DraftButton, Placeholders } from "@/components/forms";
import { Button, Check_, Confirm, Empty, Field, Input, Loaded, Loading, Modal, Notice, PageHeader, Panel, Select, Status, Table, Textarea, useAction, useToast } from "@/components/ui";
import { api, fullName, localInput, query, showDateTime, useApi, useDebounced } from "@/lib/client";
import { STAGES } from "@/lib/domain";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const r = useApi<any>(`/campaigns/${id}`);
  const live = ["active", "scheduled"].includes(r.data?.status), { reload } = r;
  useEffect(() => { if (!live) return; const t = setInterval(reload, 15000); return () => clearInterval(t); }, [live, reload]);
  return <Loaded from={r} rows={8}>{(c) => c.status === "draft" ? <Draft key={c.id} c={c} reload={r.reload} /> : <Live c={c} reload={r.reload} />}</Loaded>;
}

function Draft({ c, reload }: { c: any; reload: () => Promise<void> }) {
  const router = useRouter(), toast = useToast();
  const [f, setF] = useState({ name: c.name, subject: c.subject, body: c.body, followUpDays: c.followUpDays as number | null });
  const [people, setPeople] = useState<any[]>(c.recipientList), [dirty, setDirty] = useState(false), [pick, setPick] = useState(false), [launch, setLaunch] = useState(false), [del, setDel] = useState(false), [ask, setAsk] = useState("");
  const templates = useApi<any[]>("/templates");
  const { run, busy } = useAction();
  const set = (v: Partial<typeof f>) => { setF((o) => ({ ...o, ...v })); setDirty(true); };
  const save = () => api(`/campaigns/${c.id}`, "PATCH", { ...f, recipientIds: people.map((p) => p.id) }).then(() => setDirty(false));
  useEffect(() => { if (!dirty) return; const h = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener("beforeunload", h); return () => removeEventListener("beforeunload", h); }, [dirty]);
  return <>
    <PageHeader title={f.name || "Untitled campaign"} back={{ href: "/campaigns", label: "campaigns" }}><Button variant="danger" onClick={() => setDel(true)}>Delete draft</Button><Button busy={busy} disabled={!dirty} onClick={() => run(save, "Draft saved")}>{dirty ? "Save draft" : "Saved"}</Button><Button variant="primary" busy={busy} disabled={!people.length || !f.subject.trim() || !f.body.trim()} onClick={() => run(async () => { await save(); setLaunch(true); })}>Review and launch</Button></PageHeader>
    <div className="grid items-start gap-6 xl:grid-cols-[1fr_24rem]">
      <Panel title="Message"><div className="space-y-4">
        <Field label="Campaign name" hint="Only you see this."><Input value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Start from a template"><Select value="" blank="Choose a template" onChange={(e) => { const t = templates.data?.find((x) => x.id === e.target.value); if (t) set({ subject: t.subject, body: t.body }); }} options={(templates.data ?? []).filter((t) => t.kind === "outreach").map((t) => [t.id, t.name] as const)} /></Field><Field label="Tell the assistant what to say"><Input placeholder="Optional" value={ask} onChange={(e) => setAsk(e.target.value)} /></Field></div>
        <DraftButton kind="campaign" instructions={ask || undefined} onDraft={(d) => set({ subject: d.subject, body: d.body })} />
        <Field label="Subject"><Input value={f.subject} onChange={(e) => set({ subject: e.target.value })} /></Field>
        <Field label="Message"><Textarea id="c-body" rows={14} value={f.body} onChange={(e) => set({ body: e.target.value })} /></Field>
        <Placeholders target="c-body" value={f.body} onChange={(body) => set({ body })} />
        <Field label="Follow-up" hint="A follow-up is drafted for each person after their email goes out. You approve each one, and a reply cancels it."><Select value={f.followUpDays ?? ""} blank="No follow-up" onChange={(e) => set({ followUpDays: e.target.value ? Number(e.target.value) : null })} options={[3, 5, 7, 10, 14, 21].map((n) => [String(n), `After ${n} days`] as const)} /></Field>
      </div></Panel>
      <Panel flush title={`Recipients (${people.length})`} action={<Button small onClick={() => setPick(true)}>Choose people</Button>}>{people.length ? <ul className="max-h-[36rem] divide-y divide-line overflow-y-auto">{people.map((p) => <li key={p.id} className="flex items-center gap-3 px-5 py-2.5"><span className="min-w-0 flex-1"><span className="block truncate">{fullName(p)}</span><span className="block truncate text-sm text-silver">{p.institution ?? p.jobTitle}</span></span>{p.email ? <Status value={p.emailStatus} /> : <span className="text-sm text-warn">No email</span>}<Button small variant="quiet" aria-label={`Remove ${fullName(p)}`} onClick={() => { setPeople(people.filter((x) => x.id !== p.id)); setDirty(true); }}>Remove</Button></li>)}</ul> : <Empty title="No one chosen yet">Pick people from your prospects.</Empty>}</Panel>
    </div>
    <Picker open={pick} onClose={() => setPick(false)} chosen={people} onDone={(v) => { setPeople(v); setDirty(true); setPick(false); }} />
    <Launch open={launch} onClose={() => setLaunch(false)} id={c.id} onLaunched={async (d) => { setLaunch(false); toast(d.status === "scheduled" ? "Campaign scheduled" : "Campaign launched"); await reload(); }} />
    <Confirm open={del} onClose={() => setDel(false)} danger title="Delete this draft?" action="Delete draft" onConfirm={async () => { await api(`/campaigns/${c.id}`, "DELETE"); setDirty(false); router.push("/campaigns"); }}>The message and recipient list are removed. Your prospects are not affected.</Confirm>
  </>;
}

function Picker({ open, onClose, chosen, onDone }: { open: boolean; onClose: () => void; chosen: any[]; onDone: (v: any[]) => void }) {
  const [f, setF] = useState({ q: "", stage: "", emailStatus: "", contact: "email" }), [sel, setSel] = useState<Map<string, any>>(new Map());
  useEffect(() => { if (open) setSel(new Map(chosen.map((p) => [p.id, p]))); }, [open]); // eslint-disable-line
  const path = query({ ...useDebounced(f), limit: 200 }), r = useApi<any>(open ? `/prospects${path}` : null);
  const flip = (p: any) => setSel((m) => { const n = new Map(m); if (!n.delete(p.id)) n.set(p.id, p); return n; });
  return <Modal open={open} onClose={onClose} title="Choose recipients" wide>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3"><Input aria-label="Search" placeholder="Name, title or bank" className="col-span-2 sm:col-span-1" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /><Select aria-label="Stage" blank="Any stage" value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })} options={STAGES.map((s) => [s.id, s.label] as const)} /><Select aria-label="Email status" blank="Any email status" value={f.emailStatus} onChange={(e) => setF({ ...f, emailStatus: e.target.value })} options={[["verified", "Verified"], ["risky", "Uncertain"], ["unverified", "Not verified"]]} /></div>
    <div className="mt-3 max-h-[45dvh] overflow-y-auto rounded-[4px] border border-line"><Loaded from={r}>{(d) => d.rows.length ? <ul className="divide-y divide-line">{d.rows.map((p: any) => <li key={p.id}><label className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-raised"><input type="checkbox" className="size-5 accent-champagne" checked={sel.has(p.id)} onChange={() => flip(p)} /><span className="min-w-0 flex-1"><span className="block truncate">{fullName(p)}</span><span className="block truncate text-sm text-silver">{[p.jobTitle, p.institution].filter(Boolean).join(", ")}</span></span><Status value={p.emailStatus} /></label></li>)}</ul> : <Empty title="No prospect with an email matches" />}</Loaded></div>
    {r.data?.total > 200 && <p className="mt-2 text-sm text-silver">Showing the first 200. Use the filters to narrow the list.</p>}
    <div className="mt-4 flex flex-wrap items-center justify-end gap-2"><Button variant="quiet" className="mr-auto" onClick={() => setSel((m) => { const n = new Map(m); r.data?.rows.forEach((p: any) => n.set(p.id, p)); return n; })}>Select all shown</Button><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => onDone([...sel.values()])}>Use {sel.size} {sel.size === 1 ? "person" : "people"}</Button></div>
  </Modal>;
}

function Launch({ open, onClose, id, onLaunched }: { open: boolean; onClose: () => void; id: string; onLaunched: (d: any) => Promise<void> }) {
  const [p, setP] = useState<any>(null), [err, setErr] = useState(""), [at, setAt] = useState(0), [later, setLater] = useState(false), [when, setWhen] = useState(""), [ok, setOk] = useState(false);
  const me = useApi<any>(open ? "/me" : null), s = useApi<any>(open ? "/settings" : null);
  const { run, busy } = useAction();
  const load = () => api(`/campaigns/${id}/preview`).then((d) => { setP(d); setAt(0); }).catch((e) => setErr(e.message));
  useEffect(() => { if (open) { setP(null); setErr(""); setLater(false); setOk(false); setWhen(localInput(new Date(Date.now() + 864e5))); void load(); } }, [open]); // eslint-disable-line
  const e = p?.emails[at], recent = p?.emails.filter((x: any) => x.recentlyContacted && !x.problem).length;
  return <Modal open={open} onClose={onClose} title="Review and launch" wide>{err ? <Notice tone="bad">{err}</Notice> : !p ? <Loading /> : <div className="space-y-4">
    <p><b>{p.ready}</b> {p.ready === 1 ? "person" : "people"} will be emailed{p.blocked > 0 && <>, <b className="text-warn">{p.blocked}</b> left out</>}.</p>
    {recent > 0 && <Notice>{recent} of them {recent === 1 ? "was" : "were"} already emailed in the last 14 days.</Notice>}{me.data && !me.data.gmail && <Notice>Gmail is not connected. <Link className="text-champagne underline" href="/settings">Connect it in Settings</Link> before launching.</Notice>}{s.data && !s.data.senderName && <Notice>Your sender name is empty. Add it in Settings so recipients see who is writing.</Notice>}
    {e && <div className="rounded-md border border-line"><div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2"><Button small disabled={at === 0} onClick={() => setAt(at - 1)}>Previous</Button><span className="text-sm text-silver">Email {at + 1} of {p.emails.length}</span><Button small disabled={at === p.emails.length - 1} onClick={() => setAt(at + 1)}>Next</Button></div><div className="p-4"><p className="break-words text-sm text-silver">To {e.name}{e.email && `, ${e.email}`}</p>{e.problem ? <div className="mt-3"><Notice>Left out. {e.problem}.</Notice></div> : <><p className="mt-2 font-semibold">{e.subject}</p><p className="mt-2 max-h-64 overflow-y-auto whitespace-pre-line leading-relaxed">{e.body}</p><p className="mt-3 text-sm text-silver">{s.data?.postalAddress && `${s.data.postalAddress}. `}An opt-out link is added below the message.</p></>}</div></div>}
    <Check_ checked={later} onChange={(x) => setLater(x.target.checked)} label="Send later" />{later && <Field label="Start sending"><Input type="datetime-local" value={when} onChange={(x) => setWhen(x.target.value)} /></Field>}
    <Check_ checked={ok} onChange={(x) => setOk(x.target.checked)} label={`I have reviewed these emails and approve sending ${p.ready} from ${me.data?.gmail ?? "my Gmail account"}`} hint={s.data ? `Sent one at a time, at most ${s.data.dailyLimit} a day. You can pause or cancel.` : undefined} />
    <div className="flex justify-end gap-2"><Button onClick={onClose}>Keep editing</Button><Button variant="primary" busy={busy} disabled={!ok || !p.ready || !me.data?.gmail || (later && !when)} onClick={() => run(async () => { try { await onLaunched(await api(`/campaigns/${id}/launch`, "POST", { confirmCount: p.ready, scheduledAt: later ? new Date(when).toISOString() : undefined })); } catch (x) { setOk(false); await load(); throw x; } })}>{later ? "Schedule campaign" : "Launch campaign"}</Button></div>
  </div>}</Modal>;
}

function Live({ c, reload }: { c: any; reload: () => Promise<void> }) {
  const router = useRouter();
  const { run, busy } = useAction();
  const ai = useAction();
  const [cancel, setCancel] = useState(false), [text, setText] = useState("");
  const go = (a: string, done: string) => run(async () => { await api(`/campaigns/${c.id}/${a}`, "POST"); await reload(); }, done);
  const stats = [["Recipients", c.recipients], ["Waiting", c.queued], ["Sent", c.sent], ["Replied", c.replied], ["Bounced", c.bounced], ["Need checking", c.failed]] as const;
  return <>
    <PageHeader title={c.name} back={{ href: "/campaigns", label: "campaigns" }}>{["active", "scheduled"].includes(c.status) && <Button busy={busy} onClick={() => go("pause", "Campaign paused")}>Pause</Button>}{c.status === "paused" && <Button variant="primary" busy={busy} onClick={() => go("resume", "Campaign resumed")}>Resume</Button>}{["active", "scheduled", "paused"].includes(c.status) && <Button variant="danger" onClick={() => setCancel(true)}>Cancel campaign</Button>}<Button busy={busy} onClick={() => run(async () => { const x = await api(`/campaigns/${c.id}/duplicate`, "POST"); router.push(`/campaigns/${x.id}`); })}>Duplicate</Button></PageHeader>
    <p className="-mt-4 mb-6 flex flex-wrap items-center gap-3 text-silver"><Status value={c.status} />{c.status === "scheduled" ? `Starts ${showDateTime(c.scheduledAt)}` : `Approved ${showDateTime(c.approvedAt)}`}</p>
    <dl className="mb-7 grid grid-cols-3 gap-x-6 gap-y-5 border-y border-line py-6 lg:grid-cols-6">{stats.map(([l, n]) => <div key={l} className="flex flex-col-reverse justify-end"><dt className="text-silver">{l}</dt><dd className="font-serif text-3xl">{n}</dd></div>)}</dl>
    <div className="grid items-start gap-6 xl:grid-cols-[1fr_24rem]">
      <Panel title="Recipients" flush><Table label="Recipients" rows={c.recipientList} href={(p: any) => `/prospects/${p.id}`} columns={[{ head: "Name", cell: (p: any) => <>{fullName(p)}<span className="block text-sm font-normal text-silver">{p.institution}</span></> }, { head: "Status", cell: (p: any) => p.status ? <Status value={p.status} /> : <span className="text-silver">Left out</span> }, { head: "Sent", cell: (p: any) => <span className="text-silver">{showDateTime(p.sentAt)}</span> }, { head: "Note", cell: (p: any) => p.error ? <span className="text-sm text-silver">{p.error}</span> : null }, { head: "Action", cell: (p: any) => p.status === "queued" ? <Button small busy={busy} onClick={() => run(async () => { await api(`/messages/${p.messageId}/cancel`, "POST"); await reload(); }, "Email cancelled")}>Cancel email</Button> : null }]} /></Panel>
      <div className="space-y-6"><Panel title="Message"><p className="font-semibold">{c.subject}</p><p className="mt-2 whitespace-pre-line leading-relaxed text-silver">{c.body}</p></Panel><Panel title="Assessment" action={<Button small busy={ai.busy} onClick={() => ai.run(async () => setText((await api(`/campaigns/${c.id}/analysis`, "POST")).text))}>Analyse</Button>}><p className="whitespace-pre-line text-silver">{text || "The assistant compares these results with your other campaigns."}</p></Panel></div>
    </div>
    <Confirm open={cancel} onClose={() => setCancel(false)} danger title="Cancel this campaign?" action="Cancel campaign" onConfirm={async () => { await api(`/campaigns/${c.id}/cancel`, "POST"); await reload(); }}>{c.queued} waiting {c.queued === 1 ? "email" : "emails"} will not be sent. This cannot be undone, but you can duplicate the campaign.</Confirm>
  </>;
}
