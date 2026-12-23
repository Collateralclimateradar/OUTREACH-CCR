"use client";
import Link from "next/link";
import { use, useMemo, useState } from "react";
import { DraftButton, FollowUpForm, MeetingForm, ProspectForm } from "@/components/forms";
import { Badge, Button, Confirm, Empty, Field, Input, Loaded, Modal, Notice, PageHeader, Panel, Select, Status, Tabs, Textarea, useAction, useToast } from "@/components/ui";
import { ago, api, fullName, showDateTime, useApi } from "@/lib/client";
import { render, STAGES, stageLabel } from "@/lib/domain";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const r = useApi<any>(`/prospects/${id}`);
  return <Loaded from={r} rows={9}>{(p) => <Prospect p={p} reload={r.reload} />}</Loaded>;
}

function Prospect({ p, reload }: { p: any; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(""), [tab, setTab] = useState<"timeline" | "email">("timeline");
  const { run, busy } = useAction();
  const toast = useToast();
  const close = () => setOpen(""), who = { id: p.id, name: fullName(p), email: p.email };
  const act = (path: string, body?: unknown) => run(async () => { const x = await api(`/prospects/${p.id}/${path}`, "POST", body); toast(x.message ?? "Done"); await reload(); });
  const patch = (body: unknown, done: string) => run(async () => { await api(`/prospects/${p.id}`, "PATCH", body); await reload(); }, done);
  const mail = p.messages.filter((m: any) => m.status !== "cancelled"), canWrite = p.email && !p.suppressed && p.emailStatus !== "invalid" && !p.archivedAt;
  return <>
    <PageHeader title={fullName(p)} sub={<>{p.jobTitle}{p.jobTitle && p.institution && ", "}{p.institution && <Link className="text-platinum hover:text-champagne" href={`/banks/${p.institution.id}`}>{p.institution.name}</Link>}</>} back={{ href: "/prospects", label: "prospects" }}><Button variant="primary" disabled={!canWrite} onClick={() => setOpen("mail")}>Write email</Button><Button onClick={() => setOpen("follow")}>Plan follow-up</Button><Button onClick={() => setOpen("meet")}>Schedule meeting</Button><Button onClick={() => setOpen("edit")}>Edit</Button></PageHeader>
    <div className="mb-6 space-y-3 empty:hidden">{p.archivedAt && <Notice tone="neutral">This prospect is archived.</Notice>}{p.suppressed && <Notice>On the do-not-contact list: {p.suppressed}. No email can be sent.</Notice>}{p.email && p.emailStatus === "invalid" && <Notice>This address does not accept email. Find or enter another one.</Notice>}</div>
    <div className="grid gap-6 xl:grid-cols-[1fr_23rem]">
      <div className="min-w-0 space-y-5">
        <Tabs label="View" value={tab} onChange={setTab} items={[["timeline", "Timeline"], ["email", `Emails (${mail.length})`]]} />
        {tab === "timeline" ? <Timeline p={p} reload={reload} /> : <Mail p={p} mail={mail} reload={reload} reply={() => setOpen("reply")} canWrite={canWrite} />}
      </div>
      <div className="space-y-6">
        <Panel title="Contact">
          <Field label="Stage"><Select value={p.stage} disabled={busy} onChange={(e) => patch({ stage: e.target.value }, `Moved to ${stageLabel(e.target.value)}`)} options={STAGES.map((s) => [s.id, s.label] as const)} /></Field>
          <dl className="mt-5 space-y-3">
            <div><dt className="text-sm text-silver">Email</dt><dd className="flex flex-wrap items-center gap-2">{p.email ? <><span className="break-all">{p.email}</span><Status value={p.emailStatus} /></> : "Not known"}</dd></div>
            <div><dt className="text-sm text-silver">Phone</dt><dd>{p.phone ? <a className="text-champagne" href={`tel:${p.phone}`}>{p.phone}</a> : "Not known"}</dd></div>
            {p.department && <div><dt className="text-sm text-silver">Department</dt><dd>{p.department}</dd></div>}{p.country && <div><dt className="text-sm text-silver">Country</dt><dd>{p.country}</dd></div>}
            {p.linkedinUrl && <div><dt className="text-sm text-silver">Profile</dt><dd><a className="text-champagne hover:underline" href={p.linkedinUrl} target="_blank" rel="noreferrer">LinkedIn</a></dd></div>}
            <div className="flex gap-2"><dt className="sr-only">Priority and source</dt><dd className="flex gap-2"><Status value={p.priority} /><Badge>{{ apollo: "From Apollo", snov: "From Snov.io", csv: "Imported", manual: "Added by you" }[p.source as string] ?? p.source}</Badge></dd></div>
          </dl>
          <div className="mt-5 grid grid-cols-2 gap-2"><Button small disabled={busy} onClick={() => act("enrich", { provider: "apollo" })}>Enrich, Apollo</Button><Button small disabled={busy} onClick={() => act("enrich", { provider: "snov" })}>Find email, Snov.io</Button><Button small disabled={busy || !p.email} onClick={() => act("verify")}>Verify email</Button><Button small disabled={busy || !!p.phone} onClick={() => setOpen("phone")}>Find phone</Button><Button small disabled={!p.email} onClick={() => setOpen("list")} className="col-span-2">Add to a Snov.io list</Button></div>
          <p className="mt-3 text-sm text-silver">Lookups use credits from your provider account.</p>
        </Panel>
        <Insight id={p.id} />
        {p.context && <Panel title="Business context"><p className="whitespace-pre-line break-words">{p.context}</p></Panel>}{p.notes && <Panel title="Private notes"><p className="whitespace-pre-line break-words">{p.notes}</p></Panel>}
        <div className="flex flex-wrap gap-2"><Button small variant="quiet" onClick={() => setOpen("archive")}>{p.archivedAt ? "Restore" : "Archive"}</Button>{p.email && !p.suppressed && <Button small variant="danger" onClick={() => setOpen("block")}>Do not contact</Button>}</div>
      </div>
    </div>
    <Composer key={open === "reply" ? "r" : "n"} open={open === "mail" || open === "reply"} reply={open === "reply"} onClose={close} p={p} onSent={async () => { await reload(); setTab("email"); }} />
    <ProspectForm open={open === "edit"} onClose={close} onSaved={reload} value={p} /><FollowUpForm open={open === "follow"} onClose={close} onSaved={reload} prospect={who} /><MeetingForm open={open === "meet"} onClose={close} onSaved={reload} prospect={who} />
    <SnovList open={open === "list"} onClose={close} add={(listId) => act("snov-list", { listId })} />
    <Confirm open={open === "phone"} onClose={close} title="Ask Apollo for a phone number?" action="Request number" onConfirm={async () => { const x = await api(`/prospects/${p.id}/enrich`, "POST", { provider: "apollo", phone: true }); toast(x.message); await reload(); }}>Phone lookups cost more Apollo credits than emails. The number arrives here a few minutes later if Apollo has one.</Confirm>
    <Confirm open={open === "archive"} onClose={close} title={p.archivedAt ? "Restore this prospect?" : "Archive this prospect?"} action={p.archivedAt ? "Restore" : "Archive"} onConfirm={async () => { await api(`/prospects/${p.id}`, "PATCH", { archived: !p.archivedAt }); await reload(); }}>{p.archivedAt ? "They return to your list." : "Waiting emails and follow-ups are cancelled. The history is kept."}</Confirm>
    <Confirm open={open === "block"} onClose={close} danger title="Stop contacting this person?" action="Do not contact" onConfirm={async () => { await api("/suppressions", "POST", { email: p.email, reason: "Added by you" }); await reload(); }}>{p.email} goes on the do-not-contact list and anything waiting to be sent is cancelled.</Confirm>
  </>;
}

function Timeline({ p, reload }: { p: any; reload: () => Promise<void> }) {
  const [note, setNote] = useState("");
  const { run, busy } = useAction();
  const next = [...p.followUps.filter((f: any) => f.status === "pending").map((f: any) => ({ id: f.id, at: f.dueAt, text: f.nextAction, href: "/follow-ups", tag: f.approvedAt ? "Approved to send" : "Follow-up" })), ...p.meetings.filter((m: any) => m.status === "scheduled").map((m: any) => ({ id: m.id, at: m.startsAt, text: m.title, href: "/meetings", tag: "Meeting" }))].sort((a, b) => a.at.localeCompare(b.at));
  return <div className="space-y-5">
    <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api(`/prospects/${p.id}/note`, "POST", { text: note }); setNote(""); await reload(); }, "Note added"); }}><Input aria-label="Add a note" placeholder="Add a note to the timeline" value={note} onChange={(e) => setNote(e.target.value)} /><Button type="submit" busy={busy} disabled={!note.trim()}>Add note</Button></form>
    {next.length > 0 && <Panel title="Coming up" flush><ul className="divide-y divide-line">{next.map((n) => <li key={n.id}><Link href={n.href} className="flex min-h-12 items-center gap-4 px-5 py-2 hover:bg-raised/60"><span className="flex-1">{n.text}</span><Badge tone="gold">{n.tag}</Badge><span className="text-sm text-silver">{showDateTime(n.at)}</span></Link></li>)}</ul></Panel>}
    {p.activities.length ? <ol className="ml-1.5 border-l border-line">{p.activities.map((a: any) => <li key={a.id} className="relative py-3 pl-6"><span aria-hidden className={`absolute -left-[4.5px] top-[1.35rem] size-2 rounded-full ${a.type === "reply" ? "bg-champagne" : "bg-edge"}`} /><p className="whitespace-pre-line break-words">{a.summary}</p><p className="text-sm text-silver">{ago(a.createdAt)}</p></li>)}</ol> : <Empty title="No history yet" />}
  </div>;
}

function Mail({ p, mail, reload, reply, canWrite }: { p: any; mail: any[]; reload: () => Promise<void>; reply: () => void; canWrite: boolean }) {
  const { run, busy } = useAction();
  if (!mail.length) return <Panel><Empty title="No emails yet">Emails you send, and replies found in Gmail, appear here.</Empty></Panel>;
  return <div className="space-y-4"><div className="flex justify-end"><Button disabled={!canWrite} onClick={reply}>Reply</Button></div>
    {mail.map((m) => <article key={m.id} className={`rounded-md border bg-panel p-5 ${m.direction === "in" ? "border-champagne/40" : "border-line"}`}>
      <header className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h3 className="break-words font-semibold">{m.subject || "(no subject)"}</h3><p className="text-sm text-silver">{m.direction === "in" ? `From ${fullName(p)}` : "From you"}, {showDateTime(m.sentAt ?? m.scheduledAt)}</p></div>{m.autoReply ? <Badge>Automatic reply</Badge> : <Status value={m.status} />}</header>
      <p className="mt-3 max-h-96 overflow-y-auto whitespace-pre-line break-words leading-relaxed">{m.body}</p>
      {m.error && !["sent"].includes(m.status) && <p className="mt-3 text-sm text-warn">{m.error}</p>}
      {m.status === "uncertain" && <div className="mt-3 flex flex-wrap gap-2"><Button small busy={busy} onClick={() => run(async () => { await api(`/messages/${m.id}/resolve`, "POST", { outcome: "sent" }); await reload(); }, "Marked as sent")}>It was sent</Button><Button small busy={busy} onClick={() => run(async () => { const x = await api(`/messages/${m.id}/resolve`, "POST", { outcome: "retry" }); await reload(); if (x.status !== "sent") throw new Error(x.error); }, "Email sent")}>It was not sent, send it now</Button></div>}
      {m.status === "failed" && <Button small className="mt-3" busy={busy} onClick={() => run(async () => { const x = await api(`/messages/${m.id}/resolve`, "POST", { outcome: "retry" }); await reload(); if (x.status !== "sent") throw new Error(x.error); }, "Email sent")}>Try again</Button>}
      {m.status === "queued" && <Button small className="mt-3" busy={busy} onClick={() => run(async () => { await api(`/messages/${m.id}/cancel`, "POST"); await reload(); }, "Email cancelled")}>Cancel this email</Button>}
    </article>)}</div>;
}

function Composer({ open, reply, onClose, p, onSent }: { open: boolean; reply: boolean; onClose: () => void; p: any; onSent: () => Promise<void> }) {
  const last = p.messages.find((m: any) => ["sent", "received"].includes(m.status));
  const [subject, setSubject] = useState(reply && last ? (/^re:/i.test(last.subject) ? last.subject : `Re: ${last.subject}`) : ""), [body, setBody] = useState(""), [ask, setAsk] = useState(""), [review, setReview] = useState(false);
  const key = useMemo(() => crypto.randomUUID(), [open]); // eslint-disable-line
  const templates = useApi<any[]>(open ? "/templates" : null), settings = useApi<any>(open ? "/settings" : null), me = useApi<any>(open ? "/me" : null);
  const { run, busy } = useAction();
  const fill = (t: string) => render(t, { first_name: p.firstName, last_name: p.lastName, position: p.jobTitle, institution: p.institution?.name, country: p.country || p.institution?.country, context: p.context, sender_name: settings.data?.senderName, sender_title: settings.data?.senderTitle }).text;
  const missing = [...new Set([...render(subject, {}).missing, ...render(body, {}).missing])], sig = settings.data?.signature;
  const send = () => run(async () => { const x = await api(`/prospects/${p.id}/send`, "POST", { subject, body, clientKey: key, confirm: true }); if (x.status !== "sent") { await onSent(); onClose(); throw new Error(x.error || "The email was not sent."); } await onSent(); setSubject(""); setBody(""); setReview(false); onClose(); }, "Email sent");
  return <Modal open={open} onClose={onClose} title={review ? "Send this email?" : reply ? "Reply" : "Write email"} wide>
    {me.data && !me.data.gmail && <div className="mb-4"><Notice>Gmail is not connected. You can write now, and send after connecting it in <Link href="/settings" className="text-champagne underline">Settings</Link>.</Notice></div>}
    {review ? <div><dl className="mb-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1"><dt className="text-silver">From</dt><dd className="break-all">{me.data?.gmail}</dd><dt className="text-silver">To</dt><dd className="break-all">{p.email}</dd><dt className="text-silver">Subject</dt><dd>{subject}</dd></dl><div className="whitespace-pre-line break-words rounded-[4px] border border-line bg-obsidian p-4 leading-relaxed">{body}{sig && !body.includes(sig) && `\n\n${sig}`}</div><div className="mt-5 flex justify-end gap-2"><Button onClick={() => setReview(false)}>Keep editing</Button><Button variant="primary" busy={busy} onClick={send}>Send email</Button></div></div>
      : <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setReview(true); }}>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Start from a template"><Select value="" blank="Choose a template" onChange={(e) => { const t = templates.data?.find((x) => x.id === e.target.value); if (t) { if (!reply) setSubject(fill(t.subject)); setBody(fill(t.body)); } }} options={(templates.data ?? []).map((t) => [t.id, t.name] as const)} /></Field><Field label="Tell the assistant what to say"><Input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Optional" /></Field></div>
        <DraftButton kind={reply ? "reply" : "outreach"} prospectId={p.id} instructions={ask || undefined} onDraft={(d) => { if (!reply) setSubject(d.subject); setBody(d.body); }} />
        <Field label="Subject"><Input required value={subject} onChange={(e) => setSubject(e.target.value)} /></Field><Field label="Message" hint={sig ? "Your signature is added automatically." : undefined}><Textarea required rows={11} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
        {missing.length > 0 && <Notice>Fill in or remove: {missing.join(", ").replaceAll("_", " ")}.</Notice>}
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!!missing.length || !me.data?.gmail}>Review and send</Button></div></form>}
  </Modal>;
}

function Insight({ id }: { id: string }) {
  const [r, setR] = useState<{ kind: string; text: string } | null>(null), [kind, setKind] = useState("");
  const { run, busy } = useAction();
  const items = [["next_action", "Next action"], ["analysis", "Analyse"], ["summary", "Summarise"]] as const;
  return <Panel title="Assistant"><div className="flex flex-wrap gap-2">{items.map(([k, l]) => <Button key={k} small busy={busy && kind === k} disabled={busy} onClick={() => { setKind(k); void run(async () => setR({ kind: l, ...(await api<{ text: string }>("/ai/insight", "POST", { prospectId: id, kind: k })) })); }}>{l}</Button>)}</div>{r ? <div className="mt-4"><h3 className="text-sm text-silver">{r.kind}</h3><p className="mt-1 whitespace-pre-line leading-relaxed">{r.text}</p></div> : <p className="mt-3 text-sm text-silver">Based only on this prospect&apos;s record.</p>}</Panel>;
}

function SnovList({ open, onClose, add }: { open: boolean; onClose: () => void; add: (id: string) => Promise<boolean> }) {
  const r = useApi<any[]>(open ? "/discovery/snov-lists" : null);
  return <Modal open={open} onClose={onClose} title="Add to a Snov.io list"><Loaded from={r} rows={3}>{(l) => l.length ? <ul className="divide-y divide-line">{l.map((x) => <li key={x.id}><button type="button" onClick={async () => { if (await add(x.id)) onClose(); }} className="flex min-h-12 w-full items-center justify-between text-left hover:text-champagne"><span>{x.name}</span>{x.contacts !== null && <span className="text-sm text-silver">{x.contacts} contacts</span>}</button></li>)}</ul> : <Empty title="No lists in Snov.io">Create a list in Snov.io first.</Empty>}</Loaded></Modal>;
}
