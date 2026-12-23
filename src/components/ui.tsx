"use client";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { AlertCircle, Check, Loader2, X } from "lucide-react";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

const variants = {
  primary: "bg-champagne text-obsidian font-semibold hover:bg-[#d8c59f]",
  secondary: "border border-edge text-platinum hover:border-silver hover:bg-raised",
  quiet: "text-silver hover:bg-raised hover:text-platinum",
  danger: "border border-bad/60 text-bad hover:bg-bad/10",
};
type Variant = keyof typeof variants;
const btn = (v: Variant, small?: boolean) => cx("inline-flex items-center justify-center gap-2 rounded-[4px] transition-colors duration-200 disabled:opacity-50 whitespace-nowrap", small ? "min-h-11 lg:min-h-8 px-3 text-sm" : "min-h-11 lg:min-h-10 px-4 text-[.95rem]", variants[v]);

export function Button({ variant = "secondary", small, busy, className, children, ...p }: ComponentProps<"button"> & { variant?: Variant; small?: boolean; busy?: boolean }) {
  return <button type="button" {...p} disabled={p.disabled || busy} aria-busy={busy || undefined} className={cx(btn(variant, small), className)}>{busy && <Loader2 aria-hidden className="size-4 animate-spin" />}{children}</button>;
}
export function LinkButton({ variant = "secondary", small, className, ...p }: ComponentProps<typeof Link> & { variant?: Variant; small?: boolean }) {
  return <Link {...p} className={cx(btn(variant, small), className as string)} />;
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return <label className={cx("block", className)}><span className="mb-1.5 block text-sm text-silver">{label}</span>{children}{hint && <span className="mt-1.5 block text-sm text-silver">{hint}</span>}</label>;
}
export const Input = ({ className, ...p }: ComponentProps<"input">) => <input {...p} className={cx("field", className)} />;
export const Textarea = ({ className, ...p }: ComponentProps<"textarea">) => <textarea rows={4} {...p} className={cx("field", className)} />;
export function Select({ options, blank, className, ...p }: ComponentProps<"select"> & { options: readonly (string | readonly [string, string])[]; blank?: string }) {
  return <select {...p} className={cx("field", className)}>{blank !== undefined && <option value="">{blank}</option>}{options.map((o) => { const [v, l] = typeof o === "string" ? [o, o[0].toUpperCase() + o.slice(1)] : o; return <option key={v} value={v}>{l}</option>; })}</select>;
}
export function Check_({ label, hint, ...p }: Omit<ComponentProps<"input">, "type"> & { label: string; hint?: string }) {
  return <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2"><input type="checkbox" {...p} className="mt-0.5 size-5 shrink-0 accent-champagne" /><span>{label}{hint && <span className="block text-sm text-silver">{hint}</span>}</span></label>;
}

export function Panel({ title, action, children, className, flush }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={cx("min-w-0 rounded-md border border-line bg-panel", className)}>
      {title && <header className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 pt-3"><h2 className="font-serif text-xl">{title}</h2>{action}</header>}
      <div className={flush ? "pt-2" : cx("p-5", !!title && "pt-3")}>{children}</div>
    </section>
  );
}
export function PageHeader({ title, sub, children, back }: { title: ReactNode; sub?: ReactNode; children?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <header className="mb-7">
      {back && <Link href={back.href} className="mb-2 inline-flex min-h-9 items-center text-sm text-silver hover:text-platinum">Back to {back.label}</Link>}
      <div className="flex flex-wrap items-end justify-between gap-4"><div className="min-w-0"><h1 className="break-words font-serif text-[2rem] leading-tight md:text-[2.5rem]">{title}</h1>{sub && <p className="mt-1 text-lg text-silver">{sub}</p>}</div>{children && <div className="flex flex-wrap gap-2">{children}</div>}</div>
    </header>
  );
}

const tones = { neutral: "text-silver border-edge/70", good: "text-good border-good/40", warn: "text-warn border-warn/40", bad: "text-bad border-bad/40", gold: "text-champagne border-champagne/50" };
export type Tone = keyof typeof tones;
export const Badge = ({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) => <span className={cx("inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[.8rem]", tones[tone])}>{children}</span>;

const STATUS: Record<string, [Tone, string]> = {
  verified: ["good", "Verified"], unverified: ["neutral", "Not verified"], risky: ["warn", "Uncertain"], invalid: ["bad", "Invalid"],
  draft: ["neutral", "Draft"], scheduled: ["gold", "Scheduled"], active: ["good", "Sending"], paused: ["warn", "Paused"], completed: ["good", "Completed"], cancelled: ["neutral", "Cancelled"],
  queued: ["neutral", "Waiting"], sending: ["gold", "Sending"], sent: ["good", "Sent"], failed: ["bad", "Failed"], uncertain: ["warn", "Needs checking"], bounced: ["bad", "Bounced"], received: ["gold", "Reply"],
  no_show: ["warn", "No show"], pending: ["gold", "Pending"], done: ["good", "Done"], high: ["gold", "High"], medium: ["neutral", "Medium"], low: ["neutral", "Low"],
  connected: ["good", "Connected"], configured: ["good", "Configured"], error: ["bad", "Needs attention"], disconnected: ["neutral", "Not connected"],
};
export const Status = ({ value }: { value: string }) => { const [t, l] = STATUS[value] ?? ["neutral", value]; return <Badge tone={t}>{l}</Badge>; };

export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={cx("skeleton h-5", className)} />;
export const Loading = ({ rows = 5 }: { rows?: number }) => <div role="status" className="space-y-3 p-5"><span className="sr-only">Loading</span>{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-11" />)}</div>;
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="px-6 py-12 text-center"><p className="font-serif text-xl">{title}</p>{children && <p className="mx-auto mt-2 max-w-md text-silver">{children}</p>}{action && <div className="mt-5 flex justify-center">{action}</div>}</div>;
}
export function Notice({ tone = "warn", children }: { tone?: "warn" | "bad" | "good" | "neutral"; children: ReactNode }) {
  return <div role={tone === "bad" ? "alert" : undefined} className={cx("flex items-start gap-2.5 rounded-[4px] border px-4 py-3 text-[.95rem]", tones[tone])}><AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" /><div className="min-w-0 text-platinum">{children}</div></div>;
}
export function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return <Empty title="This could not be loaded" action={<Button onClick={retry}>Try again</Button>}>{message}</Empty>;
}
/** Loading, failure and content for one request, so no page forgets a state. */
export function Loaded<T>({ from, children, rows }: { from: { data?: T; error?: string; reload: () => void }; children: (d: T) => ReactNode; rows?: number }) {
  if (from.data !== undefined) return <>{children(from.data)}</>;
  return from.error ? <LoadError message={from.error} retry={from.reload} /> : <Loading rows={rows} />;
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [keep, setKeep] = useState(open);
  // While closing, keep showing what was there: the data behind it may already have changed.
  const last = useRef({ title, children });
  if (open) last.current = { title, children };
  const shown = open ? { title, children } : last.current;
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open) { setKeep(true); if (!d.open) d.showModal(); return; }
    if (d.open) d.close();
    const t = setTimeout(() => setKeep(false), 220);
    return () => clearTimeout(t);
  }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { if (e.target !== ref.current) return; e.preventDefault(); onClose(); }} onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}
      className={cx("fixed inset-x-0 bottom-0 top-auto m-0 max-h-[92dvh] w-full max-w-none overflow-hidden rounded-t-lg border border-line bg-panel p-0 md:inset-0 md:m-auto md:h-fit md:rounded-lg", wide ? "md:max-w-3xl" : "md:max-w-lg")}>
      {(open || keep) && (
        <div inert={!open} className="flex max-h-[92dvh] flex-col">
          <header className="flex items-center justify-between gap-4 px-5 pb-2 pt-4"><h2 id={id} className="font-serif text-2xl">{shown.title}</h2><button type="button" aria-label="Close" onClick={onClose} className="-mr-2 grid size-11 place-items-center rounded-full text-silver hover:bg-raised hover:text-platinum"><X className="size-5" /></button></header>
          <div className="overflow-y-auto px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-1">{shown.children}</div>
        </div>
      )}
    </dialog>
  );
}

export function Confirm({ open, onClose, title, children, action, onConfirm, danger }: { open: boolean; onClose: () => void; title: string; children: ReactNode; action: string; onConfirm: () => Promise<unknown>; danger?: boolean }) {
  const { run, busy } = useAction();
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="text-silver">{children}</div>
      <div className="mt-6 flex justify-end gap-2"><Button onClick={onClose}>Go back</Button><Button variant={danger ? "danger" : "primary"} busy={busy} onClick={async () => { if (await run(onConfirm)) onClose(); }}>{action}</Button></div>
    </Modal>
  );
}

type Toast = { id: number; text: string; tone: "good" | "bad" };
const ToastContext = createContext<(text: string, tone?: Toast["tone"]) => void>(() => undefined);
export const useToast = () => useContext(ToastContext);
export function Toaster({ children }: { children: ReactNode }) {
  const [items, set] = useState<Toast[]>([]);
  const n = useRef(0);
  const ref = useRef<HTMLDivElement>(null);
  const push = useCallback((text: string, tone: Toast["tone"] = "good") => {
    const id = ++n.current;
    set((s) => [...s.slice(-2), { id, text, tone }]);
    setTimeout(() => set((s) => s.filter((t) => t.id !== id)), tone === "bad" ? 9000 : 4500);
  }, []);
  // A manual popover joins the top layer, so messages stay visible above an open dialog.
  useEffect(() => { const el = ref.current; if (!el) return; if (el.matches(":popover-open")) el.hidePopover(); if (items.length) el.showPopover(); }, [items]);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div ref={ref} popover="manual" role="status" aria-live="polite" className="fixed inset-auto left-1/2 top-[max(.75rem,env(safe-area-inset-top))] m-0 w-[min(24rem,calc(100vw-2rem))] -translate-x-1/2 border-0 bg-transparent p-0 text-platinum lg:left-auto lg:right-24 lg:translate-x-0">
        <div className="space-y-2">{items.map((t) => (
          <div key={t.id} className="toast-in flex items-start gap-3 rounded-md border border-edge bg-raised/95 px-4 py-3 shadow-2xl shadow-black/50 backdrop-blur">
            {t.tone === "good" ? <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-good" /> : <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-bad" />}
            <p className="min-w-0 flex-1 break-words">{t.text}</p>
            <button type="button" aria-label="Dismiss" onClick={() => set((s) => s.filter((x) => x.id !== t.id))} className="-m-2 p-2 text-silver hover:text-platinum"><X className="size-4" /></button>
          </div>))}
        </div>
      </div>
    </ToastContext.Provider>
  );
}

/** Runs a task with a busy state and reports failures. Resolves to true when it worked. */
export function useAction() {
  const toast = useToast();
  const [busy, set] = useState(false);
  const lock = useRef(false);
  const run = useCallback(async (fn: () => Promise<unknown>, done?: string) => {
    if (lock.current) return false;
    lock.current = true; set(true);
    try { await fn(); if (done) toast(done); return true; } catch (e) { toast((e as Error).message, "bad"); return false; } finally { lock.current = false; set(false); }
  }, [toast]);
  return { run, busy };
}

export type Column<T> = { head: string; cell: (r: T) => ReactNode; className?: string; hideOnCard?: boolean };
/** A table on wide screens; on phones each row becomes its own card. The first column is the title. */
export function Table<T extends { id: string }>({ rows, columns, href, select, label }: { rows: T[]; columns: Column<T>[]; href?: (r: T) => string; select?: { ids: Set<string>; toggle: (id: string) => void; all: () => void }; label: string }) {
  const [first, ...rest] = columns;
  const title = (r: T) => (href ? <Link href={href(r)} className="block font-medium hover:text-champagne">{first.cell(r)}</Link> : first.cell(r));
  const box = (r: T) => select && <span className="grid size-11 shrink-0 place-items-center lg:size-8"><input type="checkbox" aria-label="Select row" checked={select.ids.has(r.id)} onChange={() => select.toggle(r.id)} className="size-5 accent-champagne lg:size-4" /></span>;
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table aria-label={label} className="w-full text-left text-[.95rem]">
          <thead><tr className="border-b border-line text-sm text-silver">{select && <th className="w-12 pl-3"><input type="checkbox" aria-label="Select all" checked={rows.length > 0 && rows.every((r) => select.ids.has(r.id))} onChange={select.all} className="size-5 accent-champagne lg:size-4" /></th>}{columns.map((c) => <th key={c.head} className="px-4 py-2.5 font-normal first:pl-5">{c.head}</th>)}</tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id} className="border-b border-line/70 transition-colors last:border-0 hover:bg-raised/60">{select && <td className="pl-2">{box(r)}</td>}{columns.map((c, i) => <td key={c.head} className={cx("px-4 py-3 align-middle first:pl-5", c.className)}>{i ? c.cell(r) : title(r)}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <ul className="divide-y divide-line md:hidden">{rows.map((r) => (
        <li key={r.id} className="flex gap-1 px-4 py-4">{select && <div className="-ml-2 -mt-2">{box(r)}</div>}
          <div className="min-w-0 flex-1">{title(r)}<dl className="mt-2 space-y-1.5 text-[.95rem]">{rest.filter((c) => !c.hideOnCard).map((c) => { const v = c.cell(r); return v === null || v === "" || v === undefined ? null : <div key={c.head} className="flex items-baseline justify-between gap-4"><dt className="shrink-0 text-sm text-silver">{c.head}</dt><dd className="min-w-0 break-words text-right">{v}</dd></div>; })}</dl></div>
        </li>))}
      </ul>
    </>
  );
}

export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: readonly (readonly [T, string])[]; label: string }) {
  return <div role="group" aria-label={label} className="flex max-w-full gap-1 overflow-x-auto border-b border-line">{items.map(([id, l]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} className={cx("-mb-px min-h-11 whitespace-nowrap border-b-2 px-3 transition-colors", value === id ? "border-champagne text-platinum" : "border-transparent text-silver hover:text-platinum")}>{l}</button>)}</div>;
}

export function Counter({ value }: { value: number }) {
  const [n, set] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { set(value); return; }
    const start = performance.now(), a = from.current;
    let f = 0;
    const step = (t: number) => { const k = Math.min(1, Math.max(0, t - start) / 700); set(Math.round(a + (value - a) * (1 - (1 - k) ** 3))); if (k < 1) f = requestAnimationFrame(step); else from.current = value; };
    f = requestAnimationFrame(step);
    return () => cancelAnimationFrame(f);
  }, [value]);
  return <span><span aria-hidden>{n.toLocaleString("en")}</span><span className="sr-only">{value}</span></span>;
}
