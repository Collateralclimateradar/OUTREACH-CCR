"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useMe } from "@/components/Shell";
import { Badge, Button, Empty, Input, LinkButton, Loaded, PageHeader, Panel, Status, Tabs, useAction, useToast } from "@/components/ui";
import { ago, api, fullName, query, useApi, useDebounced } from "@/lib/client";

export default function Page() { return <Suspense><Inbox /></Suspense>; }
function Inbox() {
  const [tab, setTab] = useState<"all" | "replies">(useSearchParams().get("replies") ? "replies" : "all"), [q, setQ] = useState("");
  const r = useApi<any[]>(`/conversations${query({ q: useDebounced(q), replies: tab === "replies" })}`), me = useMe(), toast = useToast();
  const { run, busy } = useAction();
  return <>
    <PageHeader title="Conversations"><Button busy={busy} disabled={!me?.gmail} onClick={() => run(async () => { const x = await api("/inbox/sync", "POST"); await r.reload(); toast(x.stored ? `${x.stored} new ${x.stored === 1 ? "message" : "messages"}` : "You are up to date"); })}>Check Gmail now</Button></PageHeader>
    <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-end md:justify-between"><Tabs label="Show" value={tab} onChange={setTab} items={[["all", "All conversations"], ["replies", "With replies"]]} /><Input type="search" aria-label="Search conversations" placeholder="Name or subject" className="md:max-w-xs" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    <Panel flush><Loaded from={r}>{(rows) => rows.length ? <ul className="divide-y divide-line">{rows.map((m) => <li key={m.id}><Link href={`/prospects/${m.prospectId}`} className="flex items-start gap-4 px-5 py-4 transition-colors hover:bg-raised/60"><span className="min-w-0 flex-1"><span className="font-medium">{fullName(m)}</span><span className="block truncate">{m.subject}</span><span className="block truncate text-silver">{m.direction === "out" && "You: "}{m.body}</span></span><span className="flex shrink-0 flex-col items-end gap-2 text-sm text-silver">{ago(m.sentAt)}{m.autoReply ? <Badge>Automatic</Badge> : m.status !== "sent" && <Status value={m.status} />}</span></Link></li>)}</ul>
      : q || tab === "replies" ? <Empty title={q ? "No conversation matches" : "No replies yet"} /> : me && !me.gmail ? <Empty title="Connect Gmail to begin" action={<LinkButton href="/settings" variant="primary">Open Settings</LinkButton>}>Your emails with prospects will be gathered here. Other mail is never stored.</Empty> : <Empty title="No conversations yet">Emails with your prospects appear here, sorted by the most recent.</Empty>}</Loaded></Panel>
  </>;
}
