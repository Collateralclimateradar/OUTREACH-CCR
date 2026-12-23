import { z } from "zod";
import { COOKIE, userFromToken, type User } from "../auth";
import { AppError } from "../errors";

export type Ctx<B = undefined> = { req: Request; params: Record<string, string>; query: URLSearchParams; body: B; user: User; token: string; ip: string };
type Access = "public" | "member" | "owner";
type Route = { method: string; parts: string[]; access: Access; body?: z.ZodType; run: (c: Ctx<any>) => Promise<unknown> };
const routes: Route[] = [];
const MAX_BODY = 2 * 1024 * 1024;

/** Every route needs a signed-in member unless it says otherwise. */
export function route<S extends z.ZodType = z.ZodUndefined>(
  spec: string, o: { access?: Access; body?: S }, run: (c: Ctx<z.output<S>>) => Promise<unknown>,
) {
  const [method, path] = spec.split(" ");
  routes.push({ method, parts: path.split("/").filter(Boolean), access: o.access ?? "member", body: o.body, run });
}

function match(method: string, path: string[]) {
  let other = false;
  for (const r of routes) {
    if (r.parts.length !== path.length) continue;
    const params: Record<string, string> = {};
    if (!r.parts.every((p, i) => (p[0] === ":" ? ((params[p.slice(1)] = path[i]), true) : p === path[i]))) continue;
    if (r.method === method) return { r, params };
    other = true;
  }
  throw new AppError(other ? "Method not allowed." : "Not found.", other ? 405 : 404, "not_found");
}

const cookie = (req: Request, name: string) => req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
export { cookie };

function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? new URL(req.url).host); } catch { return false; }
}

const json = (v: unknown, status = 200) => Response.json(v ?? { ok: true }, { status, headers: { "Cache-Control": "no-store" } });

export async function dispatch(req: Request): Promise<Response> {
  try {
    const url = new URL(req.url);
    const { r, params } = match(req.method, url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean).map(decodeURIComponent));
    const token = cookie(req, COOKIE) ?? "";
    const user = r.access === "public" ? null : await userFromToken(token);
    if (r.access !== "public") {
      if (!user) throw new AppError("Your session has ended. Sign in again.", 401, "unauthenticated");
      if (r.access === "owner" && user.role !== "owner") throw new AppError("Only the account owner can do this.", 403, "forbidden");
      if (req.method !== "GET" && !sameOrigin(req)) throw new AppError("This request came from another site.", 403, "cross_origin");
      for (const [k, v] of Object.entries(params)) if (/^id$|Id$/.test(k) && !z.uuid().safeParse(v).success) throw new AppError("Not found.", 404, "not_found");
    }
    let body: unknown;
    if (r.body) {
      const text = await req.text();
      if (text.length > MAX_BODY) throw new AppError("That is too large. Split it into smaller files.", 413);
      let raw: unknown;
      try { raw = text ? JSON.parse(text) : {}; } catch { throw new AppError("The request could not be read."); }
      const p = r.body.safeParse(raw);
      if (!p.success) {
        const i = p.error.issues[0];
        throw new AppError(`${i.path.length ? `${String(i.path.at(-1)).replace(/([A-Z])/g, " $1").toLowerCase()}: ` : ""}${i.message}`, 422, "validation", p.error.issues.map((x) => ({ path: x.path.join("."), message: x.message })));
      }
      body = p.data;
    }
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "";
    const out = await r.run({ req, params, query: url.searchParams, body, user: user!, token, ip });
    return out instanceof Response ? out : json(out);
  } catch (e) {
    if (e instanceof AppError) return json({ error: e.message, code: e.code, details: e.details }, e.status);
    console.error("Unhandled error:", e instanceof Error ? (e.stack ?? e.message) : "unknown");
    return json({ error: "Something went wrong on the server. Try again.", code: "internal" }, 500);
  }
}
