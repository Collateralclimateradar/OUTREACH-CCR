"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { MeetingForm } from "@/components/forms";
import { Button, Confirm, Empty, Field, Input, Loaded, Modal, PageHeader, Select, Status, Tabs, Textarea, useAction, useToast } from "@/components/ui";
import { api, fullName, showDateTime, showTime, useApi } from "@/lib/client";

export default function Page() { return <Suspense><Meetings /></Suspense>; }
function Meetings() {
  const [tab, setTab] = useState<"next" | "past">(useSearchParams().get("show") === "past" ? "past" : "next"), [add, setAdd] = useState(false), [edit, setEdit] = useState<any>(null), [wrap, setWrap] = useState<any>(null), [cancel, setCancel] = useState<any>(null), [making, setMaking] = useState("");
  const r = useApi<any[]>("/meetings"), toast = useToast();
  const { run, busy } = useAction();
  const upcoming = (m: any) => m.status === "scheduled" && new Date(m.endsAt) >= new Date();
  return <>
    <PageHeader title="Meetings"><Button variant="primary" onClick={() => setAdd(true)}>Schedule meeting</Button></PageHeader>
    <div className="mb-6"><Tabs label="Show" value={tab} onChange={setTab} items={[["next", "Upcoming"], ["past", "Past and cancelled"]]} /></div>
    <Loaded from={r}>{(all) => { const rows = tab === "next" ? all.filter(upcoming).reverse() : all.filter((m) => !upcoming(m)); return rows.length ? <ul className="space-y-4">{rows.map((m) => (
      <li key={m.id} className="rounded-md border border-line bg-panel p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="text-champagne">{showDateTime(m.startsAt)} to {showTime(m.endsAt)}</p><h2 className="mt-1 font-serif text-xl">{m.title}</h2><p className="text-silver">{m.prospectId && <Link className="hover:text-champagne" href={`/prospects/${m.prospectId}`}>{fullName(m)}</Link>}{m.prospectId && m.institution && ", "}{m.institution}</p>{m.location && <p className="mt-1 break-all">{/^https?:\/\//.test(m.location) ? <a className="text-champagne underline-offset-4 hover:underline" href={m.location} target="_blank" rel="noreferrer">Join the call</a> : m.location}</p>}</div><Status value={m.status} /></div>
        {m.notes && <p className="mt-3 whitespace-pre-line text-silver">{m.notes}</p>}{m.followUpActions && <p className="mt-3 whitespace-pre-line"><span className="text-silver">Agreed actions: </span>{m.followUpActions}</p>}
        {m.briefing && <details className="mt-3" open={making === m.id || undefined}><summary className="min-h-9 text-champagne">Executive briefing, {showDateTime(m.briefingAt)}</summary><p className="mt-2 max-w-[75ch] whitespace-pre-line rounded-[4px] border border-line bg-obsidian p-4 leading-relaxed">{m.briefing}</p></details>}
        <div className="mt-4 flex flex-wrap gap-2">{m.status === "scheduled" && <><Button small busy={busy && making === m.id} disabled={busy} onClick={() => { setMaking(m.id); void run(async () => { await api(`/meetings/${m.id}/briefing`, "POST"); await r.reload(); }, "Briefing ready"); }}>{m.briefing ? "Refresh briefing" : "Prepare briefing"}</Button><Button small onClick={() => setEdit(m)}>Edit</Button></>}{m.status !== "cancelled" && <Button small onClick={() => setWrap(m)}>{m.status === "scheduled" ? "Record outcome" : "Edit outcome"}</Button>}{m.status === "scheduled" && <Button small variant="quiet" onClick={() => setCancel(m)}>Cancel meeting</Button>}</div>
      </li>))}</ul> : <Empty title={tab === "next" ? "No meetings ahead" : "No past meetings"}>{tab === "next" ? "Schedule one from here or from a prospect." : undefined}</Empty>; }}</Loaded>
    <MeetingForm open={add} onClose={() => setAdd(false)} onSaved={r.reload} />{edit && <MeetingForm open onClose={() => setEdit(null)} onSaved={r.reload} value={edit} />}
    <Modal open={!!wrap} onClose={() => setWrap(null)} title="Meeting outcome">{wrap && <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void run(async () => { await api(`/meetings/${wrap.id}`, "PATCH", { status: f.get("status"), notes: f.get("notes"), followUpActions: f.get("actions") }); if (f.get("due") && wrap.prospectId) await api("/follow-ups", "POST", { prospectId: wrap.prospectId, dueAt: new Date(String(f.get("due"))).toISOString(), nextAction: String(f.get("actions") || `Follow up on ${wrap.title}`).slice(0, 300) }); await r.reload(); setWrap(null); }, "Outcome saved"); }}>
      <Field label="What happened"><Select name="status" defaultValue={wrap.status === "scheduled" ? "completed" : wrap.status} options={[["completed", "It took place"], ["no_show", "They did not attend"]]} /></Field><Field label="Notes"><Textarea name="notes" defaultValue={wrap.notes} /></Field><Field label="Agreed actions"><Textarea name="actions" rows={3} defaultValue={wrap.followUpActions} /></Field>{wrap.prospectId && wrap.status === "scheduled" && <Field label="Remind me to follow up (optional)"><Input name="due" type="datetime-local" /></Field>}<div className="flex justify-end gap-2"><Button onClick={() => setWrap(null)}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>Save outcome</Button></div></form>}</Modal>
    <Confirm open={!!cancel} onClose={() => setCancel(null)} danger title="Cancel this meeting?" action="Cancel meeting" onConfirm={async () => { const x = await api(`/meetings/${cancel.id}`, "PATCH", { status: "cancelled", notifyGuests: true }); if (x.warning) toast(x.warning, "bad"); await r.reload(); }}>{cancel?.googleEventId ? "It is removed from Google Calendar, and Google tells any invited guests." : "It stays in your history. Let the other person know yourself."}</Confirm>
  </>;
}
