"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { BarChart3, Bell, BellRing, Bot, Building2, CalendarDays, Gauge, Inbox, LogOut, Menu, Radar, Search, Send, Settings, Users } from "lucide-react";
import { ago, api, useApi, useDebounced } from "@/lib/client";
import { cx, Empty, Loaded, Modal, useAction } from "./ui";

const NAV = [
  { href: "/dashboard", label: "Command center", short: "Home", icon: Gauge }, { href: "/discover", label: "Lead intelligence", icon: Radar }, { href: "/prospects", label: "Prospects", icon: Users },
  { href: "/banks", label: "Banks", icon: Building2 }, { href: "/campaigns", label: "Campaigns", icon: Send }, { href: "/inbox", label: "Conversations", short: "Inbox", icon: Inbox }, { href: "/follow-ups", label: "Follow-ups", icon: BellRing },
  { href: "/meetings", label: "Meetings", icon: CalendarDays }, { href: "/assistant", label: "Sales assistant", icon: Bot }, { href: "/analytics", label: "Analytics", icon: BarChart3 }, { href: "/settings", label: "Settings", icon: Settings },
];
const TABS = ["/dashboard", "/prospects", "/campaigns", "/inbox"];
type Me = { user: { id: string; name: string; email: string; role: "owner" | "member" }; unread: number; gmail: string | null };
const MeContext = createContext<Me | undefined>(undefined);
export const useMe = () => useContext(MeContext);

const Mark = () => <svg aria-hidden viewBox="0 0 32 32" className="size-8 shrink-0"><circle cx="16" cy="16" r="13" fill="none" stroke="#a2a4ac" strokeWidth="1.6" strokeDasharray="1.4 5.407" /><path d="M16 16 23 8" stroke="#c8b38a" strokeWidth="1.8" strokeLinecap="round" /><circle cx="16" cy="16" r="1.8" fill="#c8b38a" /></svg>;

export default function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const me = useApi<Me>("/me");
  const { reload } = me;
  const [palette, setPalette] = useState(false), [more, setMore] = useState(false), [bell, setBell] = useState(false);
  const active = (h: string) => path === h || path.startsWith(`${h}/`);
  useEffect(() => { setMore(false); setPalette(false); setBell(false); void reload(); }, [path, reload]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p); } };
    const t = setInterval(() => { if (document.visibilityState === "visible") void reload(); }, 60000);
    addEventListener("keydown", k);
    return () => { removeEventListener("keydown", k); clearInterval(t); };
  }, [reload]);
  const signOut = async () => { await api("/auth/logout", "POST").catch(() => undefined); location.assign("/login"); };
  const unread = me.data?.unread ?? 0;
  const iconBtn = "relative grid size-11 place-items-center rounded-full text-silver transition-colors hover:bg-raised hover:text-platinum";
  return (
    <MeContext.Provider value={me.data}>
      <a href="#main" className="sr-only z-50 rounded bg-champagne px-4 py-2 text-obsidian focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[4.75rem] flex-col border-r border-line bg-obsidian md:flex xl:w-60">
        <Link href="/" className="flex h-[4.5rem] items-center justify-center gap-3 xl:justify-start xl:px-6" aria-label="CCR Outreach, opening screen"><Mark /><span className="hidden font-serif text-lg xl:block">CCR Outreach</span></Link>
        <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-2"><ul className="space-y-0.5">{NAV.map(({ href, label, icon: Icon }) => (
          <li key={href}><Link href={href} title={label} aria-current={active(href) ? "page" : undefined} className={cx("relative flex h-11 items-center justify-center gap-3 rounded-[4px] transition-colors duration-200 xl:justify-start xl:px-3", active(href) ? "bg-raised text-platinum" : "text-silver hover:bg-panel hover:text-platinum")}>
            <span aria-hidden className={cx("absolute left-0 h-5 w-0.5 rounded bg-champagne transition-opacity duration-300", active(href) ? "opacity-100" : "opacity-0")} /><Icon aria-hidden className="size-5" strokeWidth={1.6} /><span className="sr-only xl:not-sr-only">{label}</span></Link></li>))}</ul></nav>
        <div className="flex items-center justify-center gap-2 border-t border-line p-3 xl:justify-between xl:pl-5"><div className="hidden min-w-0 xl:block"><p className="truncate">{me.data?.user.name}</p><p className="truncate text-sm text-silver">{me.data?.gmail ?? "Gmail not connected"}</p></div><button type="button" onClick={signOut} aria-label="Sign out" title="Sign out" className={iconBtn}><LogOut className="size-5" strokeWidth={1.6} /></button></div>
      </aside>
      <div className="md:pl-[4.75rem] xl:pl-60">
        <header className="sticky top-0 z-20 flex h-[4.5rem] items-center gap-2 bg-obsidian/85 px-4 backdrop-blur-md md:px-8">
          <Link href="/" className="md:hidden" aria-label="CCR Outreach, opening screen"><Mark /></Link>
          <button type="button" onClick={() => setPalette(true)} className="ml-1 flex h-11 min-w-0 flex-1 items-center gap-3 rounded-full border border-line bg-panel px-4 text-silver transition-colors hover:border-edge md:ml-0 md:max-w-md"><Search aria-hidden className="size-4 shrink-0" /><span className="truncate">Search people, banks, campaigns</span><kbd className="ml-auto hidden font-sans text-sm lg:block">Ctrl K</kbd></button>
          <div className="ml-auto"><button type="button" onClick={() => setBell(true)} className={iconBtn} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}><Bell className="size-5" strokeWidth={1.6} />{unread > 0 && <span className="absolute right-1 top-1 grid h-5 min-w-5 place-items-center rounded-full bg-champagne px-1 text-xs font-semibold text-obsidian">{unread > 99 ? "99+" : unread}</span>}</button></div>
        </header>
        <main id="main" tabIndex={-1} className="mx-auto max-w-[92rem] px-4 pb-32 pt-4 outline-none md:px-8 md:pb-16">{children}</main>
      </div>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-obsidian/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {NAV.filter((n) => TABS.includes(n.href)).map(({ href, label, short, icon: Icon }) => <Link key={href} href={href} aria-current={active(href) ? "page" : undefined} className={cx("flex h-16 flex-col items-center justify-center gap-1 text-xs", active(href) ? "text-champagne" : "text-silver")}><Icon aria-hidden className="size-5" strokeWidth={1.6} />{short ?? label}</Link>)}
        <button type="button" onClick={() => setMore(true)} className={cx("flex h-16 flex-col items-center justify-center gap-1 text-xs", TABS.some(active) ? "text-silver" : "text-champagne")}><Menu aria-hidden className="size-5" strokeWidth={1.6} />More</button>
      </nav>
      <Modal open={more} onClose={() => setMore(false)} title="More">
        <ul className="grid grid-cols-2 gap-2">{NAV.filter((n) => !TABS.includes(n.href)).map(({ href, label, icon: Icon }) => <li key={href}><Link href={href} className={cx("flex min-h-14 items-center gap-3 rounded-[4px] border px-4", active(href) ? "border-champagne text-champagne" : "border-line")}><Icon aria-hidden className="size-5 shrink-0" strokeWidth={1.6} />{label}</Link></li>)}
          <li><button type="button" onClick={signOut} className="flex min-h-14 w-full items-center gap-3 rounded-[4px] border border-line px-4 text-silver"><LogOut aria-hidden className="size-5" strokeWidth={1.6} />Sign out</button></li></ul>
      </Modal>
      <Modal open={palette} onClose={() => setPalette(false)} title="Search"><Palette close={() => setPalette(false)} /></Modal>
      <Modal open={bell} onClose={() => { setBell(false); void reload(); }} title="Notifications"><Notifications /></Modal>
    </MeContext.Provider>
  );
}

function Palette({ close }: { close: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState(""), [at, setAt] = useState(0);
  const term = useDebounced(q.trim(), 180);
  const r = useApi<{ prospects: { id: string; name: string; detail: string }[]; institutions: { id: string; name: string }[]; campaigns: { id: string; name: string }[] }>(term ? `/search?q=${encodeURIComponent(term)}` : null);
  const pages = NAV.filter((n) => !q || n.label.toLowerCase().includes(q.toLowerCase())).map((n) => ({ href: n.href, name: n.label, detail: "Page" }));
  const items = [...(term && r.data ? [...r.data.prospects.map((p) => ({ href: `/prospects/${p.id}`, name: p.name, detail: p.detail || "Prospect" })), ...r.data.institutions.map((i) => ({ href: `/banks/${i.id}`, name: i.name, detail: "Institution" })), ...r.data.campaigns.map((c) => ({ href: `/campaigns/${c.id}`, name: c.name, detail: "Campaign" }))] : []), ...pages];
  const list = useRef<HTMLUListElement>(null);
  const go = useCallback((h: string) => { close(); router.push(h); }, [close, router]);
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: "nearest" }); }, [at]);
  return (
    <div>
      <input autoFocus role="combobox" aria-expanded aria-controls="palette-list" aria-activedescendant={items[at] ? `pi-${at}` : undefined} aria-label="Search" className="field" placeholder="Type a name" value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }}
        onKeyDown={(e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAt((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % Math.max(1, items.length)); } else if (e.key === "Enter" && items[at]) { e.preventDefault(); go(items[at].href); } }} />
      <ul id="palette-list" ref={list} role="listbox" aria-label="Results" className="mt-3 max-h-[50dvh] overflow-y-auto">{items.map((i, n) => <li key={i.href} id={`pi-${n}`} role="option" aria-selected={n === at} onMouseEnter={() => setAt(n)} onClick={() => go(i.href)} className={cx("flex min-h-12 cursor-pointer items-center justify-between gap-4 rounded-[4px] px-3", n === at && "bg-raised")}><span className="truncate">{i.name}</span><span className="truncate text-sm text-silver">{i.detail}</span></li>)}</ul>
      {!items.length && <p className="py-6 text-center text-silver">Nothing matches “{q}”.</p>}
    </div>
  );
}

function Notifications() {
  const r = useApi<{ id: string; title: string; href: string; readAt: string | null; createdAt: string }[]>("/notifications");
  const { run } = useAction();
  const loaded = !!r.data;
  useEffect(() => { if (loaded) void run(() => api("/notifications/read", "POST")); }, [loaded, run]);
  return <Loaded from={r} rows={3}>{(d) => d.length ? <ul className="divide-y divide-line">{d.map((n) => <li key={n.id}><Link href={n.href || "/dashboard"} className="flex min-h-14 items-center gap-3 py-3 hover:text-champagne"><span className={cx("size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-champagne")}>{!n.readAt && <span className="sr-only">New</span>}</span><span className="flex-1">{n.title}</span><span className="whitespace-nowrap text-sm text-silver">{ago(n.createdAt)}</span></Link></li>)}</ul> : <Empty title="Nothing new">Replies, due follow-ups and sending problems appear here.</Empty>}</Loaded>;
}
