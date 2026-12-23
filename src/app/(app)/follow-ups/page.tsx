"use client";
import Link from "next/link";
import { useState } from "react";
import { FollowUpForm } from "@/components/forms";
import { Badge, Button, Confirm, Empty, Loaded, PageHeader, Status, Tabs, useAction } from "@/components/ui";
import { ago, api, fullName, showDateTime, useApi } from "@/lib/client";

export default function FollowUps() {
  const [tab, setTab] = useState<"pending" | "done" | "cancelled">("pending"), [add, setAdd] = useState(false), [edit, setEdit] = useState<any>(null), [ok, setOk] = useState<any>(null);
  const r = useApi<any[]>(`/follow-ups?status=${tab}`), signature = useApi<any>("/settings").data?.signature;
  const { run, busy } = useAction();
  const mark = (f: any, status: string, done: string) => run(async () => { await api(`/follow-ups/${f.id}`, "PATCH", { status }); await r.reload(); }, done);
  return <>
    <PageHeader title="Follow-ups"><Button variant="primary" onClick={() => setAdd(true)}>Plan follow-up</Button></PageHeader>
    <div className="mb-6"><Tabs label="Show" value={tab} onChange={setTab} items={[["pending", "Pending"], ["done", "Done"], ["cancelled", "Cancelled"]]} /></div>
    <Loaded from={r}>{(rows) => rows.length ? <ul className="space-y-4">{rows.map((f) => { const late = f.status === "pending" && !f.approvedAt && new Date(f.dueAt) < new Date(); return (
      <li key={f.id} className="rounded-md border border-line bg-panel p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h2 className="font-serif text-xl"><Link className="hover:text-champagne" href={`/prospects/${f.prospectId}`}>{fullName(f)}</Link></h2><p className="text-silver">{[f.jobTitle, f.institution].filter(Boolean).join(", ")}</p></div>
          <div className="flex flex-wrap items-center gap-2">{f.priority === "high" && <Badge tone="gold">High priority</Badge>}{f.status !== "pending" ? <Status value={f.status} /> : f.approvedAt ? <Badge tone="good">Approved to send</Badge> : late ? <Badge tone="warn">Overdue</Badge> : <Badge>Pending</Badge>}</div></div>
        <p className="mt-3">{f.nextAction}</p><p className="mt-1 text-sm text-silver">{f.status === "pending" ? `${f.approvedAt ? "Sends" : "Due"} ${showDateTime(f.dueAt)}. ` : `Closed ${ago(f.completedAt)}. `}{f.statusReason && `${f.statusReason}. `}Last contact: {ago(f.lastContactedAt)}.</p>
        {f.body && <details className="mt-3"><summary className="min-h-9 text-champagne">Read the email</summary><div className="mt-2 rounded-[4px] border border-line bg-obsidian p-4"><p className="font-semibold">{f.subject}</p><p className="mt-2 whitespace-pre-line leading-relaxed">{f.body}</p></div></details>}
        {f.status === "pending" ? <div className="mt-4 flex flex-wrap gap-2">{f.body && !f.approvedAt && <Button small variant="primary" onClick={() => setOk(f)}>Approve email</Button>}<Button small onClick={() => setEdit(f)}>Edit</Button><Button small busy={busy} onClick={() => mark(f, "done", "Marked as done")}>Mark as done</Button><Button small variant="quiet" busy={busy} onClick={() => mark(f, "cancelled", "Follow-up cancelled")}>Cancel</Button></div> : f.status === "cancelled" && <Button small className="mt-4" busy={busy} onClick={() => mark(f, "pending", "Follow-up reopened")}>Reopen</Button>}
      </li>); })}</ul> : <Empty title={tab === "pending" ? "Nothing to follow up" : "Nothing here yet"}>{tab === "pending" ? "Campaigns can plan these for you, or add one yourself." : undefined}</Empty>}</Loaded>
    <FollowUpForm open={add} onClose={() => setAdd(false)} onSaved={r.reload} />{edit && <FollowUpForm open onClose={() => setEdit(null)} onSaved={r.reload} value={edit} />}
    <Confirm open={!!ok} onClose={() => setOk(null)} title="Approve this email?" action="Approve email" onConfirm={async () => { await api(`/follow-ups/${ok.id}/approve`, "POST"); await r.reload(); }}><p>It will be sent to {ok?.email ?? "this prospect"} {ok && (new Date(ok.dueAt) <= new Date() ? "within a few minutes" : `on ${showDateTime(ok.dueAt)}`)}, unless they reply first.</p><div className="mt-4 max-h-64 overflow-y-auto whitespace-pre-line rounded-[4px] border border-line bg-obsidian p-4 text-platinum"><b>{ok?.subject}</b>{"\n\n"}{ok?.body}{signature && ok && !ok.body.includes(signature) && `\n\n${signature}`}</div></Confirm>
  </>;
}
