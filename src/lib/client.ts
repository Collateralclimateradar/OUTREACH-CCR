"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export class ApiError extends Error {
  constructor(message: string, public code: string, public status: number) { super(message); }
}

export async function api<T = any>(path: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError("You appear to be offline. Check your connection and try again.", "offline", 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && data?.code === "unauthenticated" && !location.pathname.startsWith("/login")) location.assign("/login");
    throw new ApiError(data?.error ?? "Something went wrong. Try again.", data?.code ?? "error", res.status);
  }
  return data as T;
}

/** Loads data and keeps the last result on screen while it reloads. */
export function useApi<T = any>(path: string | null) {
  const [state, set] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: !!path });
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) return;
    const n = ++seq.current;
    set((s) => ({ ...s, loading: true }));
    try {
      const data = await api<T>(path);
      if (n === seq.current) set({ data, loading: false });
    } catch (e) {
      if (n === seq.current) set((s) => ({ data: s.data, error: (e as Error).message, loading: false }));
    }
  }, [path]);
  useEffect(() => { void load(); return () => { seq.current++; }; }, [load]);
  return { ...state, reload: load };
}

export function useDebounced<T>(value: T, ms = 250) {
  const [v, set] = useState(value);
  useEffect(() => { const t = setTimeout(() => set(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export const query = (o: Record<string, string | number | boolean | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== "" && v !== false) p.set(k, String(v));
  return p.size ? `?${p}` : "";
};

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", o);
const day = fmt({ day: "numeric", month: "short", year: "numeric" }), dayTime = fmt({ day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }), clock = fmt({ hour: "2-digit", minute: "2-digit" });
export const showDate = (d?: string | null) => (d ? day.format(new Date(d)) : "");
export const showDateTime = (d?: string | null) => (d ? dayTime.format(new Date(d)) : "");
export const showTime = (d: string) => clock.format(new Date(d));
export function ago(d?: string | null) {
  if (!d) return "Never";
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 0) return showDateTime(d);
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)} d ago`;
  return showDate(d);
}
/** Value for a datetime-local input, in the viewer's own time zone. */
export const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
export const fullName = (p: { firstName?: string | null; lastName?: string | null }) => `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim();
