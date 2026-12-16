import "server-only";
import { listKeys, readJson, writeJson } from "@/lib/server/cache";
import { stampConfirmed } from "@/lib/pricing/fresh";
import {
  PrizePicksApiError,
  TASK,
  ppGet,
  readUsage,
} from "@/lib/server/prizepicks-api";
import type {
  BoardHealth,
  BoardPayload,
  PropRow,
  Quote,
  Side,
  Tier,
} from "@/lib/types";

/** Leagues /compare prices. Others have PrizePicks lines but no book to compare. */
export const COMPARE_LEAGUES = [
  "NBA",
  "NFL",
  "NHL",
  "CBB",
  "CFB",
  "EPL",
  "LA LIGA",
  "SERIE A",
  "UCL",
  "MLS",
  "SOCCER",
  "TENNIS",
] as const;

/** One compact page of 100 rows costs 5 credits. */
export const CREDITS_PER_PAGE = 5;
const PAGE_LIMIT = 100;
export const MAX_PAGES = 5;

type StoredBoard = { league: string; rows: PropRow[]; health: BoardHealth };

const boardKey = (league: string) => `board-${league}`;

export function normalizeLeague(raw: string | null | undefined): string | null {
  const up = (raw ?? "").trim().toUpperCase();
  return (COMPARE_LEAGUES as readonly string[]).includes(up) ? up : null;
}

const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const str = (v: unknown): string | null =>
  typeof v === "string" && v.length > 0 ? v : null;

type RawPrice = Record<string, unknown>;
type RawRow = Record<string, unknown> & { prices?: RawPrice[] };

function normalizeQuote(p: RawPrice): Quote | null {
  const side = p.side === "over" || p.side === "under" ? (p.side as Side) : null;
  const line = num(p.line);
  const book = str(p.book);
  if (!side || line == null || !book) return null;
  return {
    book,
    side,
    line,
    sameLine: p.same_line === true,
    american: num(p.american),
    decimal: num(p.decimal),
    contract: num(p.probability),
    implied: num(p.implied_probability),
    stale: p.stale === true,
    observedAt: str(p.observed_at),
    // The full view says when the book was last seen offering the price; the compact view doesn't (see stampConfirmed).
    ...(str(p.confirmed_at) ? { confirmedAt: str(p.confirmed_at) } : {}),
  };
}


function normalizeTier(v: unknown): Tier {
  return v === "standard" || v === "goblin" || v === "demon" ? v : "unknown";
}

function twoWay(v: unknown): { over: number; under: number } | null {
  const o = v as { over_probability?: unknown; under_probability?: unknown } | null;
  const over = num(o?.over_probability);
  const under = num(o?.under_probability);
  return over != null && under != null ? { over, under } : null;
}

export function normalizeRow(r: RawRow): PropRow | null {
  const id = str(r.id);
  const line = num(r.line);
  if (!id || line == null) return null;
  const sides = Array.isArray(r.sides) ? (r.sides as unknown[]) : [];
  const nv = twoWay(r.no_vig);
  return {
    id,
    league: str(r.league) ?? "",
    player: str(r.player) ?? "Unknown player",
    team: str(r.team),
    opponent: str(r.opponent),
    stat: str(r.stat) ?? "Unknown stat",
    period: str(r.period) ?? "Full game",
    line,
    tier: normalizeTier(r.tier),
    // Unknown side availability stays permissive for "more" only.
    canMore: sides.length === 0 || sides.includes("more"),
    canLess: sides.includes("less"),
    startsAt: str(r.starts_at),
    observedAt: str(r.observed_at),
    fixtureId: str(r.fixture_id),
    playerId: str(r.player_id),
    matched: r.matched === true,
    unmatchedReason: str(r.unmatched_reason),
    quotes: (r.prices ?? []).map(normalizeQuote).filter((q): q is Quote => q !== null),
    api: {
      noVig: nv
        ? { ...nv, books: num((r.no_vig as { books_used?: unknown }).books_used) }
        : null,
      novigFair: twoWay(r.novig_fair),
    },
  };
}

type CompareMeta = {
  as_of?: string;
  delay_seconds?: number;
  next_update_at?: string;
  stale_after_seconds?: number;
  plan?: string;
  next_cursor?: string | null;
  matched_count?: number;
  compared_sources?: string[];
  warnings?: unknown[];
  note?: string;
  limit_note?: string;
  empty_reason?: { code?: string; message?: string };
};

async function fetchPage(league: string, cursor: string | null) {
  const qs = new URLSearchParams({
    league,
    priced_only: "true",
    alt_lines: "false",
    view: "compact",
    limit: String(PAGE_LIMIT),
  });
  if (cursor) qs.set("cursor", cursor);
  const { body } = await ppGet<{ data?: RawRow[]; meta?: CompareMeta }>(
    `/api/v1/compare?${qs.toString()}`,
    { task: TASK.board, auth: true, useEtag: true },
  );
  const meta = body.meta ?? {};
  return {
    rows: stampConfirmed(
      (body.data ?? []).map(normalizeRow).filter((r): r is PropRow => r !== null),
      meta.as_of ?? null,
    ),
    meta,
  };
}

function healthFrom(
  league: string,
  rows: PropRow[],
  pages: number,
  meta: CompareMeta,
): BoardHealth {
  const warnings = [
    ...(meta.warnings ?? []).map(String),
    meta.note,
    meta.limit_note,
    meta.empty_reason?.message,
  ].filter((w): w is string => Boolean(w));
  return {
    league,
    fetchedAt: new Date().toISOString(),
    pricesAsOf: meta.as_of ?? null,
    delaySeconds: num(meta.delay_seconds),
    nextUpdateAt: meta.next_update_at ?? null,
    staleAfterSeconds: num(meta.stale_after_seconds),
    plan: meta.plan ?? null,
    pages,
    nextCursor: meta.next_cursor ?? null,
    rowCount: rows.length,
    matchedCount: rows.filter((r) => r.matched).length,
    comparedSources: meta.compared_sources ?? [],
    warnings,
  };
}

export async function readBoard(league: string): Promise<BoardPayload> {
  const stored = await readJson<StoredBoard>(boardKey(league));
  return {
    league,
    // Boards saved before prices kept a confirmation time get their page's as-of time.
    rows: stampConfirmed(stored?.rows ?? [], stored?.health.pricesAsOf ?? null),
    health: stored?.health ?? null,
    usage: await readUsage(),
    fromCache: true,
  };
}

export async function cachedBoards(): Promise<{ league: string; fetchedAt: string; rows: number }[]> {
  const keys = await listKeys("board-");
  const out = [];
  for (const k of keys) {
    const b = await readJson<StoredBoard>(k);
    if (b) out.push({ league: b.league, fetchedAt: b.health.fetchedAt, rows: b.rows.length });
  }
  return out;
}

export async function refreshBoard(
  league: string,
  action: "reload" | "more",
  opts: { reserve: number; force: boolean },
): Promise<BoardPayload> {
  const stored = await readJson<StoredBoard>(boardKey(league));
  const storedRows = stampConfirmed(stored?.rows ?? [], stored?.health.pricesAsOf ?? null);
  const usage = await readUsage();
  const base: BoardPayload = {
    league,
    rows: storedRows,
    health: stored?.health ?? null,
    usage,
    fromCache: true,
  };

  const pages =
    action === "more"
      ? 1
      : Math.min(Math.max(stored?.health.pages ?? 1, 1), MAX_PAGES);
  const cost = pages * CREDITS_PER_PAGE;

  if (action === "more") {
    if (!stored?.health.nextCursor) return { ...base, note: "No more priced rows for this league." };
    if (stored.health.pages >= MAX_PAGES) {
      return { ...base, note: `Holding ${MAX_PAGES} pages already; refresh instead of paging further.` };
    }
  } else if (!opts.force && stored?.health.nextUpdateAt) {
    const next = Date.parse(stored.health.nextUpdateAt);
    if (Number.isFinite(next) && Date.now() < next) {
      return {
        ...base,
        note: "Book prices update on a fixed cycle and the next one has not landed yet; a re-fetch now would return the same prices.",
        error: {
          code: "not_due",
          message: `Next price update at ${stored.health.nextUpdateAt}.`,
        },
      };
    }
  }

  if (
    !opts.force &&
    usage.creditsRemaining != null &&
    usage.creditsRemaining - cost < opts.reserve
  ) {
    return {
      ...base,
      error: {
        code: "budget_guard",
        message: `This costs about ${cost} credits and would leave ${usage.creditsRemaining - cost}, below your reserve of ${opts.reserve}.`,
      },
    };
  }

  try {
    let rows: PropRow[];
    let meta: CompareMeta;
    let held: number;
    if (action === "more") {
      const page = await fetchPage(league, stored!.health.nextCursor);
      const seen = new Set(storedRows.map((r) => r.id));
      rows = [...storedRows, ...page.rows.filter((r) => !seen.has(r.id))];
      meta = page.meta;
      held = stored!.health.pages + 1;
    } else {
      rows = [];
      meta = {};
      held = 0;
      let cursor: string | null = null;
      const seen = new Set<string>();
      for (let i = 0; i < pages; i += 1) {
        const page = await fetchPage(league, cursor);
        for (const r of page.rows) {
          if (!seen.has(r.id)) {
            seen.add(r.id);
            rows.push(r);
          }
        }
        meta = page.meta;
        held += 1;
        cursor = page.meta.next_cursor ?? null;
        if (!cursor) break;
      }
    }
    const health = healthFrom(league, rows, held, meta);
    await writeJson<StoredBoard>(boardKey(league), { league, rows, health });
    return {
      league,
      rows,
      health,
      usage: await readUsage(),
      fromCache: false,
    };
  } catch (err) {
    if (err instanceof PrizePicksApiError) {
      return { ...base, usage: await readUsage(), error: err.info };
    }
    throw err;
  }
}
