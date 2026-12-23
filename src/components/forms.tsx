"use client";
import { useEffect, useId, useState } from "react";
import { api, fullName, localInput, query, useApi, useDebounced } from "@/lib/client";
import { INSTITUTION_TYPES, PRIORITIES, RELATIONSHIPS, SENIORITIES, STAGES, VARIABLES } from "@/lib/domain";
import { Button, Check_, Field, Input, Modal, Notice, Select, Textarea, useAction, useToast } from "./ui";

const values = (f: HTMLFormElement) => Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, String(v)]));
const Actions = ({ busy, label, onClose }: { busy: boolean; label: string; onClose: () => void }) => <div className="flex justify-end gap-2 pt-2 sm:col-span-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>{label}</Button></div>;
type FormProps<T> = { open: boolean; onClose: () => void; onSaved: (r: any) => void; value?: T };

export function BankForm({ open, onClose, onSaved, value: v }: FormProps<any>) {
  const { run, busy } = useAction();
  return <Modal open={open} onClose={onClose} title={v ? "Edit institution" : "Add institution"} wide>
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); const f = values(e.currentTarget); await run(async () => { const r = await api(v ? `/institutions/${v.id}` : "/institutions", v ? "PATCH" : "POST", { ...f, departments: f.departments.split(",").map((s) => s.trim()).filter(Boolean) }); onSaved(r); onClose(); }, v ? "Changes saved" : "Institution added"); }}>
      <Field label="Name" className="sm:col-span-2"><Input name="name" required defaultValue={v?.name} /></Field>
      <Field label="Website"><Input name="website" inputMode="url" placeholder="bank.ae" defaultValue={v?.website} /></Field>
      <Field label="Type"><Select name="type" defaultValue={v?.type ?? "Commercial bank"} options={INSTITUTION_TYPES.map((t) => [t, t] as const)} /></Field>
      <Field label="Country"><Input name="country" defaultValue={v?.country ?? "United Arab Emirates"} /></Field>
      <Field label="Headquarters"><Input name="headquarters" defaultValue={v?.headquarters} /></Field>
      <Field label="Switchboard"><Input name="phone" type="tel" defaultValue={v?.phone} /></Field>
      <Field label="Relationship"><Select name="relationship" defaultValue={v?.relationship ?? "prospect"} options={RELATIONSHIPS} /></Field>
      <Field label="Relevant departments" hint="Separate with commas." className="sm:col-span-2"><Input name="departments" defaultValue={v?.departments?.join(", ")} placeholder="Credit risk, Real estate finance" /></Field>
      <Field label="Notes" className="sm:col-span-2"><Textarea name="notes" defaultValue={v?.notes} /></Field>
      <Actions busy={busy} label={v ? "Save changes" : "Add institution"} onClose={onClose} />
    </form></Modal>;
}

export function ProspectForm({ open, onClose, onSaved, value: v, institutionId }: FormProps<any> & { institutionId?: string }) {
  const { run, busy } = useAction();
  const banks = useApi<any[]>(open ? "/institutions" : null);
  return <Modal open={open} onClose={onClose} title={v ? "Edit prospect" : "Add prospect"} wide>
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); const f = values(e.currentTarget); await run(async () => { const r = await api(v ? `/prospects/${v.id}` : "/prospects", v ? "PATCH" : "POST", { ...f, institutionId: f.institutionId || null }); onSaved(r); onClose(); }, v ? "Changes saved" : "Prospect added"); }}>
      <Field label="First name"><Input name="firstName" required defaultValue={v?.firstName} /></Field>
      <Field label="Last name"><Input name="lastName" defaultValue={v?.lastName} /></Field>
      <Field label="Institution"><Select key={banks.data ? "ready" : "wait"} name="institutionId" disabled={!banks.data} blank="None" defaultValue={v?.institutionId ?? institutionId ?? ""} options={(banks.data ?? []).map((b) => [b.id, b.name] as const)} /></Field>
      <Field label="Position"><Input name="jobTitle" defaultValue={v?.jobTitle} /></Field>
      <Field label="Business email"><Input name="email" type="email" defaultValue={v?.email ?? ""} /></Field>
      <Field label="Phone"><Input name="phone" type="tel" defaultValue={v?.phone} /></Field>
      <Field label="Department"><Input name="department" defaultValue={v?.department} /></Field>
      <Field label="Seniority"><Select name="seniority" blank="Not set" defaultValue={v?.seniority ?? ""} options={SENIORITIES} /></Field>
      <Field label="Country"><Input name="country" defaultValue={v?.country ?? "United Arab Emirates"} /></Field>
      <Field label="LinkedIn"><Input name="linkedinUrl" type="url" placeholder="https://" defaultValue={v?.linkedinUrl} /></Field>
      <Field label="Stage"><Select name="stage" defaultValue={v?.stage ?? "identified"} options={STAGES.map((s) => [s.id, s.label] as const)} /></Field>
      <Field label="Priority"><Select name="priority" defaultValue={v?.priority ?? "medium"} options={PRIORITIES} /></Field>
      <Field label="Business context" hint="Can be used in emails as the {{context}} placeholder." className="sm:col-span-2"><Textarea name="context" rows={2} defaultValue={v?.context} /></Field>
      <Field label="Private notes" className="sm:col-span-2"><Textarea name="notes" defaultValue={v?.notes} /></Field>
      <Actions busy={busy || !banks.data} label={v ? "Save changes" : "Add prospect"} onClose={onClose} />
    </form></Modal>;
}

export function ProspectPicker({ value, onChange }: { value: { id: string; name: string } | null; onChange: (v: { id: string; name: string } | null) => void }) {
  const [q, setQ] = useState("");
  const term = useDebounced(q.trim());
  const r = useApi<{ rows: any[] }>(value || !term ? null : `/prospects${query({ q: term, limit: 8 })}`);
  if (value) return <div className="field flex items-center justify-between"><span className="truncate">{value.name}</span><button type="button" className="text-sm text-champagne" onClick={() => onChange(null)}>Change</button></div>;
  return <div><Input aria-label="Find a prospect" placeholder="Type a name or bank" value={q} onChange={(e) => setQ(e.target.value)} />{term && r.data && <ul className="mt-1 max-h-52 overflow-y-auto rounded-[4px] border border-line">{r.data.rows.map((p) => <li key={p.id}><button type="button" onClick={() => onChange({ id: p.id, name: fullName(p) })} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 text-left hover:bg-raised"><span>{fullName(p)}</span><span className="truncate text-sm text-silver">{p.institution}</span></button></li>)}{!r.data.rows.length && <li className="px-3 py-3 text-silver">No prospect matches.</li>}</ul>}</div>;
}

const nextSlot = (days = 1) => { const d = new Date(Date.now() + days * 864e5); d.setHours(10, 0, 0, 0); return d; };

export function MeetingForm({ open, onClose, onSaved, value: v, prospect }: FormProps<any> & { prospect?: { id: string; name: string; email?: string | null } }) {
  const { run, busy } = useAction();
  const toast = useToast();
  const [who, setWho] = useState<{ id: string; name: string } | null>(null), [calendar, setCalendar] = useState(false);
  useEffect(() => { if (open) { setWho(prospect ?? (v?.prospectId ? { id: v.prospectId, name: fullName(v) } : null)); setCalendar(false); } }, [open]); // eslint-disable-line
  const start = v ? new Date(v.startsAt) : nextSlot(), end = v ? new Date(v.endsAt) : new Date(nextSlot().getTime() + 1800e3);
  return <Modal open={open} onClose={onClose} title={v ? "Edit meeting" : "Schedule meeting"}>
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); const f = values(e.currentTarget); await run(async () => {
      const body = { title: f.title, location: f.location, notes: f.notes, startsAt: new Date(f.startsAt).toISOString(), endsAt: new Date(f.endsAt).toISOString(), prospectId: who?.id ?? null };
      const r = await api(v ? `/meetings/${v.id}` : "/meetings", v ? "PATCH" : "POST", v ? { ...body, notifyGuests: f.notifyGuests === "on" } : { ...body, calendar, invite: calendar && f.invite === "on" });
      toast(r.warning ?? (v ? "Changes saved" : "Meeting scheduled"), r.warning ? "bad" : "good"); onSaved(r); onClose(); }); }}>
      <Field label="Title" className="sm:col-span-2"><Input name="title" required defaultValue={v?.title ?? (prospect ? `CCR introduction with ${prospect.name}` : "")} /></Field>
      <div className="sm:col-span-2"><span className="mb-1.5 block text-sm text-silver">Prospect</span><ProspectPicker value={who} onChange={setWho} /></div>
      <Field label="Starts"><Input name="startsAt" type="datetime-local" required defaultValue={localInput(start)} /></Field>
      <Field label="Ends"><Input name="endsAt" type="datetime-local" required defaultValue={localInput(end)} /></Field>
      <Field label="Place or video link" className="sm:col-span-2"><Input name="location" defaultValue={v?.location} /></Field>
      <Field label="Private notes" className="sm:col-span-2"><Textarea name="notes" rows={3} defaultValue={v?.notes} /></Field>
      <div className="sm:col-span-2">{v ? v.googleEventId && <Check_ name="notifyGuests" label="Email guests about this change" /> : <><Check_ checked={calendar} onChange={(e) => setCalendar(e.target.checked)} label="Add to Google Calendar" />{calendar && who && <Check_ name="invite" label={`Send ${who.name} a calendar invitation`} hint="Google emails the invitation as soon as you schedule." />}</>}</div>
      <Actions busy={busy} label={v ? "Save changes" : "Schedule meeting"} onClose={onClose} />
    </form></Modal>;
}

export function FollowUpForm({ open, onClose, onSaved, value: v, prospect }: FormProps<any> & { prospect?: { id: string; name: string } }) {
  const { run, busy } = useAction();
  const [who, setWho] = useState<{ id: string; name: string } | null>(null), [subject, setSubject] = useState(""), [body, setBody] = useState("");
  const templates = useApi<any[]>(open ? "/templates" : null);
  useEffect(() => { if (open) { setWho(prospect ?? (v ? { id: v.prospectId, name: fullName(v) } : null)); setSubject(v?.subject ?? ""); setBody(v?.body ?? ""); } }, [open]); // eslint-disable-line
  return <Modal open={open} onClose={onClose} title={v ? "Edit follow-up" : "Plan follow-up"} wide>
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); const f = values(e.currentTarget); await run(async () => {
      const data = { nextAction: f.nextAction, priority: f.priority, dueAt: new Date(f.dueAt).toISOString(), subject, body };
      onSaved(await api(v ? `/follow-ups/${v.id}` : "/follow-ups", v ? "PATCH" : "POST", v ? data : { ...data, prospectId: who?.id ?? "" })); onClose(); }, v ? "Follow-up updated" : "Follow-up planned"); }}>
      {!v && !prospect && <div className="sm:col-span-2"><span className="mb-1.5 block text-sm text-silver">Prospect</span><ProspectPicker value={who} onChange={setWho} /></div>}
      <Field label="Next action" className="sm:col-span-2"><Input name="nextAction" required defaultValue={v?.nextAction ?? "Send a follow-up email"} /></Field>
      <Field label="Due"><Input name="dueAt" type="datetime-local" required defaultValue={localInput(v ? new Date(v.dueAt) : nextSlot(3))} /></Field>
      <Field label="Priority"><Select name="priority" defaultValue={v?.priority ?? "medium"} options={PRIORITIES} /></Field>
      <div className="flex flex-wrap items-end gap-2 sm:col-span-2"><Field label="Start from a template" className="min-w-52 flex-1"><Select value="" blank="Choose a template" onChange={(e) => { const t = templates.data?.find((x) => x.id === e.target.value); if (t) { setSubject(t.subject); setBody(t.body); } }} options={(templates.data ?? []).filter((t) => t.kind === "follow_up").map((t) => [t.id, t.name] as const)} /></Field>
        {who && <DraftButton kind="follow_up" prospectId={who.id} onDraft={(d) => { setSubject(d.subject); setBody(d.body); }} />}</div>
      <Field label="Email subject (optional)" className="sm:col-span-2"><Input value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
      <Field label="Email message (optional)" hint="Nothing is sent until you approve it on the Follow-ups page. Editing withdraws an earlier approval." className="sm:col-span-2"><Textarea rows={8} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      <Actions busy={busy} label={v ? "Save changes" : "Plan follow-up"} onClose={onClose} />
    </form></Modal>;
}

export function DraftButton({ kind, prospectId, instructions, onDraft, label = "Draft with the assistant" }: { kind: "outreach" | "follow_up" | "reply" | "campaign"; prospectId?: string; instructions?: string; onDraft: (d: { subject: string; body: string }) => void; label?: string }) {
  const { run, busy } = useAction();
  return <Button busy={busy} onClick={() => run(async () => onDraft(await api("/ai/draft", "POST", { kind, prospectId, instructions })), "Draft ready. Review it before sending.")}>{label}</Button>;
}

/** Inserts a placeholder at the cursor of the field with the given id. */
export function Placeholders({ target, value, onChange }: { target: string; value: string; onChange: (v: string) => void }) {
  return <div className="flex flex-wrap gap-1.5" role="group" aria-label="Insert placeholder">{VARIABLES.map(([k, l]) => <button key={k} type="button" className="min-h-9 rounded-full border border-line px-3 text-sm text-silver transition-colors hover:border-edge hover:text-platinum lg:min-h-7" onClick={() => {
    const el = document.getElementById(target) as HTMLTextAreaElement, t = `{{${k}}}`, a = el.selectionStart ?? value.length, b = el.selectionEnd ?? a;
    onChange(value.slice(0, a) + t + value.slice(b)); requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + t.length, a + t.length); }); }}>{l}</button>)}</div>;
}

export function CsvImport({ open, onClose, onSaved, kind }: { open: boolean; onClose: () => void; onSaved: () => void; kind: "institutions" | "prospects" }) {
  const { run, busy } = useAction();
  const [text, setText] = useState(""), [name, setName] = useState(""), [result, setResult] = useState<{ added: number; skipped: string[] } | null>(null);
  const id = useId();
  useEffect(() => { if (open) { setText(""); setName(""); setResult(null); } }, [open]);
  const cols = kind === "institutions" ? "name, website, country, headquarters, type, phone, notes" : "first name, last name, email, title, bank, website, department, country, phone, linkedin";
  return <Modal open={open} onClose={onClose} title={`Import ${kind}`}>
    {result ? <div className="space-y-4"><Notice tone="good">{result.added} added{result.skipped.length ? `, ${result.skipped.length} skipped` : ""}.</Notice>{result.skipped.length > 0 && <ul className="max-h-52 overflow-y-auto text-sm text-silver">{result.skipped.map((s, i) => <li key={i} className="py-0.5">{s}</li>)}</ul>}<div className="flex justify-end"><Button variant="primary" onClick={onClose}>Done</Button></div></div>
      : <div className="space-y-4"><p className="text-silver">Choose a CSV file with a header row. Recognised columns: {cols}.</p>
        <label htmlFor={id} className="grid min-h-28 cursor-pointer place-items-center rounded-md border border-dashed border-edge px-4 text-center hover:border-champagne">{name || "Choose a CSV file"}<input id={id} type="file" accept=".csv,text/csv" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setName(f.name); setText(await f.text()); } }} /></label>
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} disabled={!text} onClick={() => run(async () => { setResult(await api(`/${kind}/import`, "POST", { csv: text })); onSaved(); })}>Import</Button></div></div>}
  </Modal>;
}
