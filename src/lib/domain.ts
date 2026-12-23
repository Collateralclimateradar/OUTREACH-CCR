/** Vocabulary shared by the server and the interface. */
export const STAGES = [
  { id: "identified", label: "Identified" }, { id: "contacted", label: "Contacted" }, { id: "replied", label: "Replied" },
  { id: "meeting", label: "Meeting" }, { id: "evaluation", label: "Evaluation" }, { id: "pilot", label: "Pilot" },
  { id: "won", label: "Client" }, { id: "lost", label: "Closed, no fit" },
] as const;
export type Stage = (typeof STAGES)[number]["id"];
export const stageIds = STAGES.map((s) => s.id) as [Stage, ...Stage[]];
export const stageLabel = (id: string) => STAGES.find((s) => s.id === id)?.label ?? id;

export const PRIORITIES = ["high", "medium", "low"] as const;
export const RELATIONSHIPS = ["prospect", "engaged", "client", "partner", "dormant"] as const;
export const INSTITUTION_TYPES = ["Commercial bank", "Islamic bank", "Digital bank", "Development bank", "Investment bank", "Finance company", "Other"] as const;
export const EMAIL_STATUSES = ["unverified", "verified", "risky", "invalid"] as const;
export const SENIORITIES = [
  ["c_suite", "C-suite"], ["vp", "Vice president"], ["head", "Head"], ["director", "Director"], ["manager", "Manager"], ["senior", "Senior"], ["entry", "Entry"],
] as const;
export const TARGET_TITLES = [
  "Chief Risk Officer", "Chief Credit Officer", "Chief Executive Officer", "Chief Financial Officer", "Head of Risk", "Senior Risk Manager",
  "Climate Risk Officer", "Head of ESG", "Chief Sustainability Officer", "Credit Risk Analyst", "Head of Credit Risk", "Head of Real Estate Finance",
];
export const VARIABLES = [
  ["first_name", "First name"], ["last_name", "Last name"], ["position", "Position"], ["institution", "Institution"], ["country", "Country"],
  ["context", "Business context"], ["sender_name", "Your name"], ["sender_title", "Your title"],
] as const;

const TOKEN = /\{\{\s*([a-z_]+)\s*\}\}/g;
export type Vars = Record<string, string | null | undefined>;
export function render(text: string, vars: Vars): { text: string; missing: string[] } {
  const missing = new Set<string>();
  const out = text.replace(TOKEN, (_m, k: string) => {
    const v = vars[k]?.trim();
    if (!v) { missing.add(k); return `{{${k}}}`; }
    return v;
  });
  return { text: out, missing: [...missing] };
}

export function domainOf(url: string): string | null {
  const d = url.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#:]/)[0];
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) ? d : null;
}

/** RFC 4180 CSV, including quoted commas and line breaks. Keys are normalised to snake_case. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [[]];
  let cell = "", quoted = false;
  const t = text.replace(/^\ufeff/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { rows.at(-1)!.push(cell); cell = ""; }
    else if (c === "\n") { rows.at(-1)!.push(cell); cell = ""; rows.push([]); }
    else if (c !== "\r") cell += c;
  }
  rows.at(-1)!.push(cell);
  const [head, ...body] = rows;
  const keys = head.map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_"));
  return body.filter((r) => r.some((c) => c.trim())).map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? "").trim()])));
}
