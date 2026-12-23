"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useMe } from "@/components/Shell";
import { Button, Confirm, Empty, Field, Input, Loaded, Modal, Notice, PageHeader, Panel, Select, Status, Table, Tabs, Textarea, useAction, useToast } from "@/components/ui";
import { ago, api, showDate, showDateTime, useApi } from "@/lib/client";

type Tab = "connections" | "sending" | "blocked" | "account" | "team" | "audit";
export default function Page() { return <Suspense><Settings /></Suspense>; }

function Settings() {
  const me = useMe(), owner = me?.user.role === "owner";
  const [tab, setTab] = useState<Tab>("connections");
  const items = [["connections", "Connections"], ["sending", "Sending"], ["blocked", "Do not contact"], ["account", "Your account"], ...(owner ? [["team", "Team"], ["audit", "Audit log"]] : [])] as [Tab, string][];
  return <><PageHeader title="Settings" /><div className="mb-7"><Tabs label="Section" value={tab} onChange={setTab} items={items} /></div>{!me ? null : tab === "connections" ? <Connections owner={owner} /> : tab === "sending" ? <Sending owner={owner} /> : tab === "blocked" ? <Blocked owner={owner} /> : tab === "account" ? <Account /> : tab === "team" ? <Team me={me.user.id} /> : <Audit />}</>;
}

function Connections({ owner }: { owner: boolean }) {
  const r = useApi<any>("/integrations"), sp = useSearchParams(), router = useRouter(), toast = useToast();
  const [form, setForm] = useState(""), [off, setOff] = useState("");
  const { run, busy } = useAction();
  const outcome = sp.get("google");
  useEffect(() => { if (outcome) { toast(outcome === "connected" ? "Gmail connected" : outcome, outcome === "connected" ? "good" : "bad"); router.replace("/settings"); } }, [outcome, router, toast]);
  const info = { google: ["Gmail and Google Calendar", "Sends from your own address, finds replies and adds meetings. Your Google password is never seen or stored."], apollo: ["Apollo", "Finds institutions and decision-makers, and enriches contact details."], snov: ["Snov.io", "Finds people by company domain, looks up emails and verifies them."], ai: ["AI assistant", "Drafts emails, prepares briefings and answers questions about your records, using Claude."] } as const;
  const names: Record<string, string> = { google: "Gmail", apollo: "Apollo", snov: "Snov.io", ai: "the assistant" };
  return <Loaded from={r}>{(d) => <><div className="grid gap-5 lg:grid-cols-2">{(["google", "apollo", "snov", "ai"] as const).map((k) => { const x = d[k], on = x.status !== "disconnected"; return (
    <section key={k} className="flex flex-col rounded-md border border-line bg-panel p-5"><div className="flex items-start justify-between gap-3"><h2 className="font-serif text-xl">{info[k][0]}</h2><Status value={x.status} /></div><p className="mt-1 text-silver">{info[k][1]}</p>
      {x.account && <p className="mt-3 break-all">Connected as {x.account}</p>}{k === "google" && on && x.meta.calendar === false && <p className="mt-2 text-sm text-warn">Calendar access was not granted. Reconnect to allow it.</p>}{k === "ai" && on && <p className="mt-3">Model: {x.model}</p>}{x.fromEnvironment && <p className="mt-3 text-sm text-silver">Set through the server environment.</p>}{x.lastError && <div className="mt-3"><Notice>{x.lastError}</Notice></div>}{x.checkedAt && <p className="mt-2 text-sm text-silver">Checked {ago(x.checkedAt)}</p>}
      {k === "google" && !x.configured && <div className="mt-3"><Notice>Google sign-in needs setting up on the server first: add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, and register this redirect address in Google Cloud: <span className="break-all text-champagne">{x.redirectUri}</span></Notice></div>}
      {owner ? <div className="mt-auto flex flex-wrap gap-2 pt-5">{k === "google" ? <Button small variant={on ? "secondary" : "primary"} disabled={!x.configured} onClick={() => location.assign("/api/integrations/google/start")}>{on ? "Reconnect" : "Connect Gmail"}</Button> : <Button small variant={on ? "secondary" : "primary"} onClick={() => setForm(k)}>{on ? "Replace key" : "Connect"}</Button>}{on && <Button small busy={busy} onClick={() => run(async () => { try { await api(`/integrations/${k}/test`, "POST"); } finally { await r.reload(); } }, "The connection works")}>Test</Button>}{on && !x.fromEnvironment && <Button small variant="quiet" onClick={() => setOff(k)}>Disconnect</Button>}</div> : <p className="mt-auto pt-5 text-sm text-silver">The account owner manages connections.</p>}
    </section>); })}</div>
    <Modal open={!!form} onClose={() => setForm("")} title={`Connect ${names[form] ?? ""}`}>{form && <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.currentTarget)); void run(async () => { await api(`/integrations/${form}`, "POST", v); await r.reload(); setForm(""); }, "Connected"); }}>
      {form === "snov" ? <><Field label="API user ID"><Input name="clientId" required autoComplete="off" /></Field><Field label="API secret" hint="Both are in your Snov.io account settings, under API."><Input name="clientSecret" type="password" required autoComplete="off" /></Field></> : <Field label="API key" hint={form === "apollo" ? "Create it in Apollo under Settings, Integrations, API. People search may need a master key." : "Create it in the Claude Console."}><Input name="apiKey" type="password" required autoComplete="off" /></Field>}
      {form === "ai" && <Field label="Model"><Input name="model" defaultValue={d.ai.model} /></Field>}<p className="text-sm text-silver">The key is tested first, then stored encrypted. It is never shown again.</p><div className="flex justify-end gap-2"><Button onClick={() => setForm("")}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>Connect</Button></div></form>}</Modal>
    <Confirm open={!!off} onClose={() => setOff("")} danger title={`Disconnect ${names[off] ?? ""}?`} action="Disconnect" onConfirm={async () => { await api(`/integrations/${off}`, "DELETE"); await r.reload(); }}>{off === "google" ? "Sending and reply tracking stop. Waiting emails stay on hold until you reconnect." : "The stored key is deleted. Your saved records stay."}</Confirm></>}</Loaded>;
}

function Sending({ owner }: { owner: boolean }) {
  const r = useApi<any>("/settings");
  const { run, busy } = useAction();
  return <Loaded from={r}>{(s) => <Panel className="max-w-3xl"><form onSubmit={(e) => { e.preventDefault(); const v: any = Object.fromEntries(new FormData(e.currentTarget)); void run(() => api("/settings", "PATCH", { ...v, dailyLimit: Number(v.dailyLimit), secondsBetween: Number(v.secondsBetween) }), "Settings saved"); }}><fieldset disabled={!owner} className="grid gap-4 sm:grid-cols-2">
    <Field label="Sender name"><Input name="senderName" defaultValue={s.senderName} /></Field><Field label="Sender title"><Input name="senderTitle" defaultValue={s.senderTitle} /></Field>
    <Field label="Signature" hint="Added below every email that does not already contain it." className="sm:col-span-2"><Textarea name="signature" defaultValue={s.signature} /></Field><Field label="Business address" hint="Shown in campaign and follow-up emails. Many anti-spam rules require it." className="sm:col-span-2"><Input name="postalAddress" defaultValue={s.postalAddress} /></Field>
    <Field label="Emails per day" hint="For campaigns and follow-ups."><Input name="dailyLimit" type="number" min={1} max={500} required defaultValue={s.dailyLimit} /></Field><Field label="Seconds between emails"><Input name="secondsBetween" type="number" min={10} max={3600} required defaultValue={s.secondsBetween} /></Field><Field label="Time zone"><Input name="timezone" required defaultValue={s.timezone} /></Field>
    {owner && <div className="flex justify-end sm:col-span-2"><Button type="submit" variant="primary" busy={busy}>Save settings</Button></div>}</fieldset></form></Panel>}</Loaded>;
}

function Blocked({ owner }: { owner: boolean }) {
  const r = useApi<any[]>("/suppressions"), [email, setEmail] = useState("");
  const { run, busy } = useAction();
  return <div className="max-w-3xl space-y-5"><p className="text-silver">These addresses are never emailed. People who use the opt-out link are added automatically and stay here.</p>
    <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api("/suppressions", "POST", { email }); setEmail(""); await r.reload(); }, "Address added"); }}><Input type="email" required aria-label="Email address" placeholder="Email address" value={email} onChange={(e) => setEmail(e.target.value)} /><Button type="submit" busy={busy}>Add address</Button></form>
    <Panel flush><Loaded from={r}>{(rows) => rows.length ? <Table label="Do not contact" rows={rows.map((x) => ({ ...x, id: x.email }))} columns={[{ head: "Address", cell: (x) => <span className="break-all">{x.email}</span> }, { head: "Reason", cell: (x) => x.reason }, { head: "Added", cell: (x) => <span className="text-silver">{showDate(x.createdAt)}</span> }, { head: "Action", cell: (x) => owner && !x.reason.startsWith("Opted out") ? <Button small busy={busy} onClick={() => run(async () => { await api(`/suppressions/${encodeURIComponent(x.email)}`, "DELETE"); await r.reload(); }, "Address removed")}>Remove</Button> : null }]} /> : <Empty title="No one is on the list" />}</Loaded></Panel></div>;
}

function Account() {
  const me = useMe();
  const { run, busy } = useAction();
  return <Panel title="Change password" className="max-w-lg"><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const el = e.currentTarget, v = Object.fromEntries(new FormData(el)); void run(async () => { await api("/auth/password", "POST", v); el.reset(); }, "Password changed. Other devices were signed out."); }}><p className="text-silver">Signed in as {me?.user.email}</p><input type="hidden" autoComplete="username" value={me?.user.email ?? ""} readOnly /><Field label="Current password"><Input name="current" type="password" autoComplete="current-password" required /></Field><Field label="New password" hint="At least 12 characters."><Input name="next" type="password" autoComplete="new-password" minLength={12} required /></Field><Button type="submit" variant="primary" busy={busy}>Change password</Button></form></Panel>;
}

function Team({ me }: { me: string }) {
  const r = useApi<any[]>("/users"), [add, setAdd] = useState(false);
  const { run, busy } = useAction();
  const patch = (id: string, v: unknown, done: string) => run(async () => { await api(`/users/${id}`, "PATCH", v); await r.reload(); }, done);
  return <><div className="mb-4 flex justify-end"><Button variant="primary" onClick={() => setAdd(true)}>Add person</Button></div><Panel flush><Loaded from={r}>{(rows) => <Table label="Team" rows={rows} columns={[{ head: "Name", cell: (u) => <>{u.name}<span className="block break-all text-sm text-silver">{u.email}</span></> }, { head: "Role", cell: (u) => u.role === "owner" ? "Owner" : "Member" }, { head: "Access", cell: (u) => u.active ? "Active" : "Removed" }, { head: "Action", cell: (u) => u.id === me ? <span className="text-silver">You</span> : <Button small busy={busy} onClick={() => patch(u.id, { active: !u.active }, u.active ? "Access removed" : "Access restored")}>{u.active ? "Remove access" : "Restore access"}</Button> }]} />}</Loaded></Panel>
    <Modal open={add} onClose={() => setAdd(false)} title="Add person"><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.currentTarget)); void run(async () => { await api("/users", "POST", v); await r.reload(); setAdd(false); }, "Person added"); }}><Field label="Name"><Input name="name" required /></Field><Field label="Email"><Input name="email" type="email" required /></Field><Field label="First password" hint="At least 12 characters. Share it privately and ask them to change it."><Input name="password" type="password" minLength={12} autoComplete="new-password" required /></Field><Field label="Role" hint="Members can work with prospects and send email. Owners also manage connections and people."><Select name="role" defaultValue="member" options={["member", "owner"]} /></Field><div className="flex justify-end gap-2"><Button onClick={() => setAdd(false)}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>Add person</Button></div></form></Modal></>;
}

function Audit() {
  const r = useApi<any[]>("/audit");
  const words = (a: string) => { const s = a.replace(/[._]/g, " "); return s[0].toUpperCase() + s.slice(1); };
  return <Panel flush><Loaded from={r}>{(rows) => rows.length ? <Table label="Audit log" rows={rows} columns={[{ head: "Event", cell: (a) => words(a.action) }, { head: "By", cell: (a) => a.user ?? "Removed user" }, { head: "When", cell: (a) => showDateTime(a.createdAt) }, { head: "Details", cell: (a) => <span className="break-all text-sm text-silver">{Object.entries(a.meta).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${v}`).join(", ")}</span> }, { head: "Address", cell: (a) => a.ip }]} /> : <Empty title="No events yet" />}</Loaded></Panel>;
}
