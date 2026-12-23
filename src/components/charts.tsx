"use client";
import Link from "next/link";
import { useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button, cx } from "./ui";

// Checked for colour-blind separation and contrast against the panel colour.
export const SERIES = ["#b58a3c", "#4f8fce"] as const;
export type SeriesDef = { key: string; label: string };
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function Tip({ active, payload, label, series }: { active?: boolean; payload?: readonly { dataKey?: unknown; value?: unknown }[]; label?: unknown; series: SeriesDef[] }) {
  if (!active || !payload?.length) return null;
  return <div className="rounded-[4px] border border-edge bg-raised px-3 py-2 text-sm shadow-xl"><p className="mb-1 text-silver">{day(String(label))}</p>{series.map((s, i) => <p key={s.key} className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-sm" style={{ background: SERIES[i] }} />{s.label}<b className="ml-auto pl-4">{String(payload.find((p) => p.dataKey === s.key)?.value ?? 0)}</b></p>)}</div>;
}

/** Up to two daily series on one shared axis, with a table for anyone who prefers numbers. */
export function DailyChart({ data, series, kind = "area", empty }: { data: Record<string, any>[]; series: SeriesDef[]; kind?: "area" | "bar"; empty: string }) {
  const [table, setTable] = useState(false);
  const total = data.reduce((n, d) => n + series.reduce((m, s) => m + Number(d[s.key]), 0), 0);
  if (!total) return <p className="grid h-60 place-items-center px-6 text-center text-silver">{empty}</p>;
  const axes = <>
    <CartesianGrid vertical={false} stroke="#26262b" />
    <XAxis dataKey="day" tickFormatter={day} tick={{ fill: "#a2a4ac", fontSize: 13 }} tickLine={false} axisLine={{ stroke: "#3a3a40" }} minTickGap={40} />
    <YAxis allowDecimals={false} width={34} tick={{ fill: "#a2a4ac", fontSize: 13 }} tickLine={false} axisLine={false} />
    <Tooltip cursor={kind === "bar" ? { fill: "#ffffff0a" } : { stroke: "#6d6f78" }} content={(p) => <Tip active={p.active} payload={p.payload} label={p.label} series={series} />} />
  </>;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">{series.length > 1 && series.map((s, i) => <span key={s.key} className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-sm" style={{ background: SERIES[i] }} />{s.label}</span>)}<Button small variant="quiet" className="ml-auto" aria-pressed={table} onClick={() => setTable(!table)}>{table ? "Show chart" : "Show table"}</Button></div>
      {table ? <div className="h-60 overflow-auto"><table className="w-full text-left text-[.95rem]"><thead className="sticky top-0 bg-panel text-sm text-silver"><tr><th className="py-2 font-normal">Day</th>{series.map((s) => <th key={s.key} className="py-2 text-right font-normal">{s.label}</th>)}</tr></thead><tbody>{[...data].reverse().map((d) => <tr key={d.day} className="border-t border-line"><td className="py-1.5">{day(d.day)}</td>{series.map((s) => <td key={s.key} className="text-right">{d[s.key]}</td>)}</tr>)}</tbody></table></div>
        : <div className="h-60" role="img" aria-label={`${series.map((s) => s.label).join(" and ")} per day. Use Show table for the values.`}><ResponsiveContainer width="100%" height="100%">
          {kind === "bar" ? <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>{axes}{series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.label} fill={SERIES[i]} radius={[4, 4, 0, 0]} maxBarSize={18} />)}</BarChart>
            : <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>{axes}{series.map((s, i) => <Area key={s.key} type="linear" dataKey={s.key} name={s.label} stroke={SERIES[i]} strokeWidth={2} fill={SERIES[i]} fillOpacity={0.1} activeDot={{ r: 5, stroke: "#121215", strokeWidth: 2 }} />)}</AreaChart>}
        </ResponsiveContainer></div>}
    </div>
  );
}

type StageRow = { stage: string; label: string; prospects: number; banks: number };
const pt = (r: number, a: number) => { const t = ((a - 90) * Math.PI) / 180; return `${(100 + r * Math.cos(t)).toFixed(2)} ${(100 + r * Math.sin(t)).toFixed(2)}`; };
const sector = (r0: number, r1: number, a: number, b: number) => `M${pt(r0, a)}L${pt(r1, a)}A${r1} ${r1} 0 0 1 ${pt(r1, b)}L${pt(r0, b)}A${r0} ${r0} 0 0 0 ${pt(r0, a)}Z`;

/** The pipeline as a watch dial: each stage keeps its place, and its length shows how many prospects are there. */
export function PipelineDial({ rows }: { rows: StageRow[] }) {
  const [on, setOn] = useState<string | null>(null);
  const max = Math.max(1, ...rows.map((r) => r.prospects)), total = rows.reduce((n, r) => n + r.prospects, 0), step = 360 / rows.length;
  const focus = rows.find((r) => r.stage === on);
  return (
    <div className="grid items-center gap-6 sm:grid-cols-[minmax(0,15rem)_1fr] lg:grid-cols-[minmax(0,17rem)_1fr]">
      <svg viewBox="0 0 200 200" className="mx-auto w-full max-w-64" aria-hidden>
        {Array.from({ length: 80 }, (_, i) => <path key={i} d={`M${pt(i % 10 ? 95 : 92, i * 4.5)}L${pt(98, i * 4.5)}`} stroke={i % 10 ? "#4a4b53" : "#a2a4ac"} strokeWidth={i % 10 ? 0.5 : 1} />)}
        {rows.map((r, i) => { const a = i * step + 1.5, b = (i + 1) * step - 1.5; return (
          <g key={r.stage} onMouseEnter={() => setOn(r.stage)} onMouseLeave={() => setOn(null)}>
            <path d={sector(42, 88, a, b)} fill={on === r.stage ? "#222227" : "#18181b"} />
            {r.prospects > 0 && <path d={sector(42, 44 + 44 * (r.prospects / max), a, b)} fill={SERIES[0]} opacity={!on || on === r.stage ? 1 : 0.45} style={{ transition: "opacity .2s" }} />}
          </g>); })}
        <text x="100" y="103" textAnchor="middle" className="fill-platinum font-serif" fontSize="28">{focus?.prospects ?? total}</text>
        <text x="100" y="118" textAnchor="middle" fill="#a2a4ac" fontSize="8.5">{focus?.label ?? (total === 1 ? "prospect" : "prospects")}</text>
      </svg>
      <ul>{rows.map((r) => <li key={r.stage}><Link href={`/prospects?stage=${r.stage}`} onMouseEnter={() => setOn(r.stage)} onMouseLeave={() => setOn(null)} onFocus={() => setOn(r.stage)} onBlur={() => setOn(null)} className={cx("flex min-h-11 items-center gap-3 rounded-[4px] px-3 transition-colors lg:min-h-9", on === r.stage && "bg-raised")}><span className="flex-1 whitespace-nowrap">{r.label}</span><span className="whitespace-nowrap text-sm text-silver">{r.banks} {r.banks === 1 ? "bank" : "banks"}</span><span className="w-10 text-right font-semibold">{r.prospects}</span></Link></li>)}</ul>
    </div>
  );
}
