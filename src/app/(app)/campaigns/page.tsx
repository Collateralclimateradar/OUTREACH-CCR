"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Placeholders } from "@/components/forms";
import { Button, Confirm, Empty, Field, Input, Loaded, Modal, PageHeader, Panel, Select, Status, Table, Tabs, Textarea, useAction } from "@/components/ui";
import { api, showDate, useApi } from "@/lib/client";

export default function Campaigns() {
  const [tab, setTab] = useState<"campaigns" | "templates">("campaigns");
  const r = useApi<any[]>("/campaigns"), router = useRouter();
  const { run, busy } = useAction();
  const create = () => run(async () => { const c = await api("/campaigns", "POST", { name: "New campaign" }); router.push(`/campaigns/${c.id}`); });
  return <>
    <PageHeader title="Campaigns"><Button variant="primary" busy={busy} onClick={create}>New campaign</Button></PageHeader>
    <div className="mb-6"><Tabs label="View" value={tab} onChange={setTab} items={[["campaigns", "Campaigns"], ["templates", "Templates"]]} /></div>
    {tab === "templates" ? <Templates /> : <Panel flush><Loaded from={r}>{(rows) => rows.length ? <Table label="Campaigns" rows={rows} href={(c) => `/campaigns/${c.id}`} columns={[{ head: "Campaign", cell: (c) => c.name }, { head: "Status", cell: (c) => <Status value={c.status} /> }, { head: "Recipients", cell: (c) => c.recipients }, { head: "Sent", cell: (c) => c.sent }, { head: "Replied", cell: (c) => c.replied }, { head: "Bounced", cell: (c) => c.bounced }, { head: "Created", cell: (c) => <span className="text-silver">{showDate(c.createdAt)}</span> }]} /> : <Empty title="No campaigns yet" action={<Button variant="primary" busy={busy} onClick={create}>New campaign</Button>}>Choose recipients, write one message, and check every personalised email before anything is sent.</Empty>}</Loaded></Panel>}
  </>;
}

function Templates() {
  const r = useApi<any[]>("/templates");
  const [edit, setEdit] = useState<any>(null), [del, setDel] = useState<any>(null);
  const { run, busy } = useAction();
  const save = () => run(async () => { const { id, name, kind, subject, body } = edit; await api(id ? `/templates/${id}` : "/templates", id ? "PATCH" : "POST", { name, kind, subject, body }); await r.reload(); setEdit(null); }, "Template saved");
  return <><div className="mb-4 flex justify-end"><Button onClick={() => setEdit({ name: "", kind: "outreach", subject: "", body: "" })}>New template</Button></div>
    <Loaded from={r}>{(rows) => <ul className="grid gap-4 lg:grid-cols-2">{rows.map((t) => <li key={t.id} className="flex flex-col rounded-md border border-line bg-panel p-5"><div className="flex justify-between gap-3"><h2 className="font-serif text-xl">{t.name}</h2><span className="shrink-0 text-sm text-silver">{t.kind === "outreach" ? "Outreach" : "Follow-up"}</span></div><p className="mt-2 font-medium">{t.subject}</p><p className="mt-2 line-clamp-5 whitespace-pre-line text-silver">{t.body}</p><div className="mt-auto flex gap-2 pt-4"><Button small onClick={() => setEdit(t)}>Edit</Button>{!t.key && <Button small variant="danger" onClick={() => setDel(t)}>Delete</Button>}</div></li>)}</ul>}</Loaded>
    <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? "Edit template" : "New template"} wide>{edit && <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}><div className="grid gap-4 sm:grid-cols-2"><Field label="Name"><Input required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field><Field label="Used for"><Select value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })} options={[["outreach", "Outreach"], ["follow_up", "Follow-up"]]} /></Field></div><Field label="Subject"><Input required value={edit.subject} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} /></Field><Field label="Message"><Textarea id="tpl-body" required rows={11} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></Field><Placeholders target="tpl-body" value={edit.body} onChange={(body) => setEdit({ ...edit, body })} /><div className="flex justify-end gap-2"><Button onClick={() => setEdit(null)}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>Save template</Button></div></form>}</Modal>
    <Confirm open={!!del} onClose={() => setDel(null)} danger title="Delete this template?" action="Delete template" onConfirm={async () => { await api(`/templates/${del.id}`, "DELETE"); await r.reload(); }}>“{del?.name}” is removed. Campaigns that used it keep their text.</Confirm></>;
}
