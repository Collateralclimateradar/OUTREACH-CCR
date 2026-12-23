"use client";
import { useEffect, useRef, useState } from "react";
import { Button, Confirm, cx, LinkButton, Loaded, Notice, PageHeader } from "@/components/ui";
import { api, useApi } from "@/lib/client";

const IDEAS = ["Who should I contact first today, and why?", "Which decision-makers are we missing at our target banks?", "How are the campaigns performing?", "Prepare me for my next meeting."];
export default function Assistant() {
  const r = useApi<any[]>("/ai/chat"), conn = useApi<any>("/integrations");
  const [text, setText] = useState(""), [pending, setPending] = useState(""), [error, setError] = useState(""), [clear, setClear] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const off = conn.data?.ai.status === "disconnected";
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [r.data, pending]);
  const send = async (m: string) => { if (!m.trim() || pending) return; setPending(m); setText(""); setError(""); try { await api("/ai/chat", "POST", { message: m }); await r.reload(); } catch (e) { setError((e as Error).message); setText(m); } setPending(""); };
  const bubble = (role: string) => cx("max-w-[min(44rem,92%)] whitespace-pre-line break-words leading-relaxed", role === "user" ? "ml-auto rounded-lg bg-raised px-4 py-3" : "border-l-2 border-champagne/60 pl-4");
  return <>
    <PageHeader title="Sales assistant">{!!r.data?.length && <Button onClick={() => setClear(true)}>Clear conversation</Button>}</PageHeader>
    <div className="mx-auto max-w-4xl">
      {off && <div className="mb-6"><Notice>The assistant is not connected yet. Add an AI provider key to start.</Notice><LinkButton href="/settings" className="mt-3">Open Settings</LinkButton></div>}
      <Loaded from={r}>{(rows) => <div className="min-h-[40dvh] space-y-6 pb-6" aria-live="polite">
        {!rows.length && !pending && <div className="py-8"><p className="max-w-xl font-serif text-2xl">Ask about your prospects, campaigns and meetings.</p><p className="mt-2 max-w-xl text-silver">It reads your records and drafts text. It cannot send email or change anything.</p><ul className="mt-6 grid gap-2 sm:grid-cols-2">{IDEAS.map((i) => <li key={i}><button type="button" disabled={off} onClick={() => send(i)} className="min-h-14 w-full rounded-md border border-line px-4 py-3 text-left transition-colors hover:border-champagne disabled:opacity-50">{i}</button></li>)}</ul></div>}
        {rows.map((m) => <div key={m.id} dir="auto" className={bubble(m.role)}>{m.content}</div>)}
        {pending && <><div dir="auto" className={bubble("user")}>{pending}</div><p className="pl-4 text-silver" role="status">Reading your records…</p></>}
        {error && <Notice tone="bad">{error}</Notice>}<div ref={end} className="scroll-mb-40" /></div>}</Loaded>
      <form className="sticky bottom-20 flex items-end gap-2 bg-obsidian pb-3 pt-2 md:bottom-0 md:pb-6" onSubmit={(e) => { e.preventDefault(); void send(text); }}><textarea dir="auto" aria-label="Message" rows={2} disabled={off} className="field !min-h-14 flex-1" placeholder="Ask a question or request a draft" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer: fine)").matches) { e.preventDefault(); void send(text); } }} /><Button type="submit" variant="primary" busy={!!pending} disabled={off || !text.trim()} className="!min-h-14">Send</Button></form>
    </div>
    <Confirm open={clear} onClose={() => setClear(false)} danger title="Clear this conversation?" action="Clear conversation" onConfirm={async () => { await api("/ai/chat", "DELETE"); await r.reload(); }}>The messages are deleted. Your prospects and campaigns are not affected.</Confirm>
  </>;
}
