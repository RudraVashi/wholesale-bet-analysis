import "server-only";
import { SOURCE_LABEL } from "@/lib/extra-books";
import type { ApiErrorInfo, ExtraSource } from "@/lib/types";

/** An error from a price source that's safe to show and save: no URL, no key. */
export function errorInfo(source: ExtraSource, status: number, body: unknown, key: string): ApiErrorInfo {
  const b = (body && typeof body === "object" ? body : {}) as { message?: unknown; error?: unknown; detail?: unknown };
  // SportsGameOdds and OddsPapi say it under "message" or "error", PropLine under "detail".
  const said = [b.message, b.error, b.detail].map((x) => (x && typeof x === "object" ? (x as { message?: unknown }).message : x)).find((x) => typeof x === "string");
  const code = status === 429 ? "rate_limited" : status === 401 || status === 403 ? "unauthorized" : `http_${status}`;
  return { code, message: `${SOURCE_LABEL[source]}: ${((said as string | undefined) ?? `HTTP ${status}`).split(key).join("***").slice(0, 200)}` };
}

export class SourceError extends Error {
  constructor(
    public info: ApiErrorInfo,
    public status: number,
    public retryAfterMs: number | null,
  ) {
    super(info.message);
  }
}

/** Asks a price source, and turns whatever goes wrong into a SourceError. */
export async function askSource(source: ExtraSource, url: string, key: string, headers: Record<string, string> = {}, seconds = 45): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { accept: "application/json", ...headers }, cache: "no-store", signal: AbortSignal.timeout(seconds * 1000) });
  } catch (err) {
    throw lost(source, err, seconds);
  }
  if (res.ok) return res;
  const after = Number(res.headers.get("retry-after"));
  throw new SourceError(errorInfo(source, res.status, await res.json().catch(() => null), key), res.status, Number.isFinite(after) && after > 0 ? after * 1000 : null);
}

/** No answer, or one that broke off. Network errors can carry the URL, so their text is never passed on. */
export function lost(source: ExtraSource, err: unknown, seconds: number): SourceError {
  const timeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
  return new SourceError({ code: timeout ? "timeout" : "network", message: `${SOURCE_LABEL[source]}: ${timeout ? `no answer in ${seconds} seconds` : "could not connect"}` }, 0, null);
}
