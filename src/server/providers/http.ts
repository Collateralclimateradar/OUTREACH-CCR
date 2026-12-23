import { AppError } from "../errors";

/** Failure from an outside service. `ambiguous` means the request may still have taken effect. */
export class ProviderError extends AppError {
  constructor(public provider: string, message: string, public httpStatus: number, public ambiguous = false, public retryAfter?: number) {
    super(message, httpStatus === 429 ? 429 : 502, httpStatus === 401 ? "provider_auth" : "provider_error");
  }
}

type Opts = { method?: string; headers?: Record<string, string>; json?: unknown; form?: Record<string, string>; timeoutMs?: number };

function explain(provider: string, status: number, detail: string) {
  const d = detail ? ` ${provider} said: "${detail}"` : "";
  if (status === 401) return `${provider} rejected the credentials. Check the connection in Settings.${d}`;
  if (status === 402) return `${provider} reports that your plan has no credits left.${d}`;
  if (status === 403) return `${provider} does not allow this on your plan or key.${d}`;
  if (status === 404) return `${provider} could not find that record.${d}`;
  if (status === 429) return `${provider} is limiting requests. Try again in a minute.${d}`;
  if (status >= 500) return `${provider} is having trouble right now. Try again shortly.`;
  return `${provider} could not process the request.${d}`;
}

export async function call<T = any>(provider: string, url: string, o: Opts = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: o.method ?? "GET",
      headers: {
        Accept: "application/json",
        ...(o.json !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(o.form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
        ...o.headers,
      },
      body: o.json !== undefined ? JSON.stringify(o.json) : o.form ? new URLSearchParams(o.form) : undefined,
      signal: AbortSignal.timeout(o.timeoutMs ?? 25000),
      redirect: "error",
    });
  } catch {
    throw new ProviderError(provider, `Could not reach ${provider}. Check the network and try again.`, 0, true);
  }
  const text = await res.text().catch(() => "");
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* handled below */ }
  if (!res.ok) {
    const raw = body?.error?.message ?? body?.error_description ?? body?.message ?? body?.error ?? body?.errors?.[0]?.message ?? "";
    const detail = typeof raw === "string" ? raw.slice(0, 200) : "";
    const ra = Number(res.headers.get("retry-after"));
    throw new ProviderError(provider, explain(provider, res.status, detail), res.status, res.status >= 500, Number.isFinite(ra) && ra > 0 ? ra : undefined);
  }
  if (text && body === null) throw new ProviderError(provider, `${provider} returned a response that could not be read.`, res.status, true);
  return body as T;
}
