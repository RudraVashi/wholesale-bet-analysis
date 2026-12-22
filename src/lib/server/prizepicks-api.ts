import "server-only";
import { createHash } from "crypto";
import { readJson, writeJson } from "@/lib/server/cache";
import type { ApiErrorInfo, ApiUsage } from "@/lib/types";

/**
 * prizepicksapi.com REST client. The key is read here, on the server, and is
 * never returned to the browser, written to the cache, or put in an error.
 */

const BASE = "https://prizepicksapi.com";
export const USAGE_KEY = "pp-usage";

/** X-User-Request summaries: what this desk is doing, no personal data. */
export const TASK = {
  board: "Personal live player-props dashboard: PrizePicks lines vs no-vig sportsbook and exchange prices",
  coverage: "Personal live player-props dashboard: list leagues with current PrizePicks lines",
  payouts: "Personal live player-props dashboard: read the standard payout table for break-evens",
  cheatSheet: "Personal live player-props dashboard: read the free plays-today cheat sheet for a daily pick and payout flags",
  esports: "Personal live player-props dashboard: track where esports lines opened, how they move and how often they are picked",
  slot: "Personal live player-props dashboard: read the standard PrizePicks lines for one game time to price them against sportsbook odds",
  pregame: "Personal live player-props dashboard: before tonight's games, read the standard PrizePicks lines for one stat to price them against sportsbook odds",
  reread: "Personal live player-props dashboard: check that a few PrizePicks lines still have the same number before suggesting them together",
} as const;

export class PrizePicksApiError extends Error {
  constructor(
    public info: ApiErrorInfo,
    public status: number,
    /** The picks a lineup link was refused for, and why. */
    public problems: { leg: string; reason: string }[] = [],
  ) {
    super(info.message);
  }
}

export function apiConfigured(): boolean {
  return Boolean(process.env.PRIZEPICKS_API_KEY?.trim());
}

function taskHeader(task: string): string {
  return task.replace(/[^\x20-\x7E]/g, (c) => encodeURIComponent(c)).slice(0, 500);
}

const EMPTY_USAGE: ApiUsage = {
  creditsRemaining: null,
  creditsLimit: null,
  resetAt: null,
  lastCost: null,
  usageUnit: null,
  updatedAt: null,
  notice: null,
};

export async function readUsage(): Promise<ApiUsage> {
  return { ...EMPTY_USAGE, ...((await readJson<ApiUsage>(USAGE_KEY)) ?? {}) };
}

function intHeader(h: Headers, name: string): number | null {
  const v = h.get(name);
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function recordUsage(h: Headers, body: unknown): Promise<void> {
  const prev = await readUsage();
  const remaining = intHeader(h, "x-credits-remaining");
  const limit = intHeader(h, "x-credits-limit-month") ?? intHeader(h, "x-quota-limit-month");
  const meta = (body as { meta?: { usage_notice?: { notify_user?: boolean; user_message?: string } } })?.meta;
  const notice =
    meta?.usage_notice?.notify_user && meta.usage_notice.user_message
      ? meta.usage_notice.user_message
      : (h.get("x-quota-warning") ?? prev.notice);
  await writeJson<ApiUsage>(USAGE_KEY, {
    creditsRemaining: remaining ?? prev.creditsRemaining,
    creditsLimit: limit ?? prev.creditsLimit,
    resetAt: h.get("x-quota-reset") ?? prev.resetAt,
    lastCost: intHeader(h, "x-credits-cost") ?? prev.lastCost,
    usageUnit: h.get("x-usage-unit") ?? prev.usageUnit,
    updatedAt: new Date().toISOString(),
    notice,
  });
}

type EtagEntry = { etag: string; body: unknown };

function etagKey(url: string) {
  return `pp-etag-${createHash("sha1").update(url).digest("hex").slice(0, 16)}`;
}

type ErrorBody = {
  error?: {
    code?: string;
    message?: string;
    user_message?: string;
    upgrade_url?: string;
    next_plan?: { upgrade_url?: string };
    problems?: { leg?: unknown; reason?: unknown }[];
  };
  message?: string;
  upgrade_url?: string;
};

function toError(status: number, h: Headers, body: ErrorBody | null): PrizePicksApiError {
  const e = body?.error;
  const retry = intHeader(h, "retry-after");
  const upgradeUrl = e?.upgrade_url ?? e?.next_plan?.upgrade_url ?? body?.upgrade_url ?? null;
  // user_message is meant to be shown to the person word for word.
  const message = e?.user_message ?? e?.message ?? body?.message ?? `PrizePicks API HTTP ${status}`;
  let code = e?.code?.toLowerCase() ?? `http_${status}`;
  if (status === 401) code = "invalid_key";
  if (status === 429 && !e?.code) code = "rate_limited";
  const problems = Array.isArray(e?.problems) ? e.problems : [];
  return new PrizePicksApiError(
    { code, message, upgradeUrl, retryAfterSeconds: retry },
    status,
    problems.flatMap((p) => (typeof p?.leg === "string" ? [{ leg: p.leg, reason: String(p.reason ?? "") }] : [])),
  );
}

export async function ppGet<T>(
  pathAndQuery: string,
  /** `once`: no second try. A request whose answer got lost may have been charged, so a check on a budget asks once. */
  opts: { task: string; auth: boolean; useEtag?: boolean; once?: boolean },
): Promise<{ body: T; notModified: boolean }> {
  const url = `${BASE}${pathAndQuery}`;
  const headers: Record<string, string> = {
    Accept: "application/json",
    "X-User-Request": taskHeader(opts.task),
  };
  if (opts.auth) {
    const key = process.env.PRIZEPICKS_API_KEY?.trim();
    if (!key) {
      throw new PrizePicksApiError(
        { code: "not_configured", message: "PRIZEPICKS_API_KEY is not set in .env.local" },
        0,
      );
    }
    headers.Authorization = `Bearer ${key}`;
  }

  const ek = etagKey(url);
  const cached = opts.useEtag ? await readJson<EtagEntry>(ek) : null;
  if (cached?.etag) headers["If-None-Match"] = cached.etag;

  let res: Response | null = null;
  const tries = opts.once ? 1 : 2;
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    try {
      res = await fetch(url, {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(25_000),
      });
    } catch (err) {
      if (attempt === tries) {
        throw new PrizePicksApiError(
          {
            code: "network",
            message: err instanceof Error ? `Network error: ${err.message}` : "Network error",
          },
          0,
        );
      }
      continue;
    }
    if (res.status !== 503 || attempt === tries) break;
    await new Promise((r) => setTimeout(r, 800 + Math.random() * 800));
  }
  if (!res) throw new PrizePicksApiError({ code: "network", message: "No response" }, 0);

  if (res.status === 304 && cached) {
    if (opts.auth) await recordUsage(res.headers, null);
    return { body: cached.body as T, notModified: true };
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (opts.auth) await recordUsage(res.headers, body);
  if (!res.ok) throw toError(res.status, res.headers, body as ErrorBody | null);

  const etag = res.headers.get("etag");
  if (opts.useEtag && etag) await writeJson<EtagEntry>(ek, { etag, body });
  return { body: body as T, notModified: false };
}
