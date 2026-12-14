import "server-only";
import {
  ESPORTS_LEAGUES,
  lineFromCompact,
  markLeagueEmpty,
  mergeRead,
  pruneOld,
  type EsportsLeague,
  type EsportsLine,
  type FreshLine,
} from "@/lib/esports";
import { readJson, writeJson } from "@/lib/server/cache";
import { PrizePicksApiError, TASK, ppGet, readUsage } from "@/lib/server/prizepicks-api";
import { getCoverage } from "@/lib/server/reference";
import type { ApiErrorInfo, ApiUsage } from "@/lib/types";

/** Tracked lines build up over time, so clearing the cache keeps them (see /api/status). */
export const ESPORTS_KEY = "esports-track";
/** A compact read of up to 100 lines costs 1 credit (max_credits caps it). */
export const CREDITS_PER_LEAGUE = 1;
const LIMIT = 100;

export interface EsportsRead {
  league: EsportsLeague;
  /** When this desk read the league. */
  readAt: string;
  /** PrizePicks' board as of, per the API. */
  asOf: string | null;
  rows: number;
  /** More lines than one read holds. */
  truncated: boolean;
}

interface Store {
  lines: Record<string, EsportsLine>;
  reads: Partial<Record<EsportsLeague, EsportsRead>>;
}

export interface EsportsLeagueInfo {
  league: EsportsLeague;
  /** Lines on PrizePicks per the free coverage check; null when it failed. */
  onBoard: number | null;
  read: EsportsRead | null;
}

export interface EsportsPayload {
  leagues: EsportsLeagueInfo[];
  lines: EsportsLine[];
  usage: ApiUsage;
  coverageAt: string | null;
  /** What the last check did, in plain English. */
  note?: string;
  error?: ApiErrorInfo;
}

const EMPTY: Store = { lines: {}, reads: {} };

async function payload(store: Store, extra: Pick<EsportsPayload, "note" | "error"> = {}): Promise<EsportsPayload> {
  const coverage = await getCoverage();
  const count = new Map(coverage.leagues.map((l) => [l.league, l.projections]));
  const failed = coverage.leagues.length === 0;
  return {
    leagues: ESPORTS_LEAGUES.map((league) => ({
      league,
      onBoard: failed ? null : (count.get(league) ?? 0),
      read: store.reads[league] ?? null,
    })),
    lines: Object.values(store.lines),
    usage: await readUsage(),
    coverageAt: coverage.observedAt,
    ...extra,
  };
}

/** What's tracked so far. Spends nothing (the coverage check is free). */
export async function readEsports(): Promise<EsportsPayload> {
  return payload((await readJson<Store>(ESPORTS_KEY)) ?? EMPTY);
}

type Compact = { data?: Record<string, unknown>[]; meta?: { next_cursor?: string | null; board?: { leagues?: { as_of?: string | null }[] }; observed_at?: string } };

/**
 * Reads every esports league with lines on PrizePicks (1 credit each) and
 * folds them into the tracked lines. Leagues with none spend nothing.
 */
export async function refreshEsports(opts: { reserve: number; force: boolean }): Promise<EsportsPayload> {
  let store = (await readJson<Store>(ESPORTS_KEY)) ?? EMPTY;
  const coverage = await getCoverage();
  const count = new Map(coverage.leagues.map((l) => [l.league, l.projections]));
  const known = coverage.leagues.length > 0;
  // Without coverage, try the two leagues people play most.
  const live = ESPORTS_LEAGUES.filter((l) => (known ? (count.get(l) ?? 0) > 0 : l === "CS2" || l === "VAL"));
  const now = Date.now();

  if (known) for (const l of ESPORTS_LEAGUES) if (!live.includes(l)) store = { ...store, lines: markLeagueEmpty(store.lines, l) };

  if (!live.length) {
    store = { ...store, lines: pruneOld(store.lines, now) };
    await writeJson(ESPORTS_KEY, store);
    return payload(store, { note: "No esports lines on PrizePicks right now, so nothing was read and no credits were spent." });
  }

  const cost = live.length * CREDITS_PER_LEAGUE;
  const usage = await readUsage();
  if (!opts.force && usage.creditsRemaining != null && usage.creditsRemaining - cost < opts.reserve) {
    return payload(store, {
      error: {
        code: "budget_guard",
        message: `This costs ${cost} credit${cost === 1 ? "" : "s"} and would leave ${usage.creditsRemaining - cost}, below your reserve of ${opts.reserve}.`,
      },
    });
  }

  const done: string[] = [];
  let error: ApiErrorInfo | undefined;
  for (const league of live) {
    try {
      const { body } = await ppGet<Compact>(
        `/api/v1/projections?league=${encodeURIComponent(league)}&view=compact&limit=${LIMIT}&max_credits=${CREDITS_PER_LEAGUE}`,
        { task: TASK.esports, auth: true, useEtag: true },
      );
      const readAt = new Date().toISOString();
      const rows = (body.data ?? []).map((r) => lineFromCompact(r, league)).filter((r): r is FreshLine => r != null);
      store = {
        lines: mergeRead(store.lines, league, rows, readAt),
        reads: {
          ...store.reads,
          [league]: {
            league,
            readAt,
            asOf: body.meta?.board?.leagues?.[0]?.as_of ?? body.meta?.observed_at ?? null,
            rows: rows.length,
            truncated: Boolean(body.meta?.next_cursor),
          },
        },
      };
      done.push(`${league} ${rows.length}`);
    } catch (err) {
      if (!(err instanceof PrizePicksApiError)) throw err;
      error = err.info;
      break;
    }
  }
  store = { ...store, lines: pruneOld(store.lines, now) };
  await writeJson(ESPORTS_KEY, store);
  return payload(store, { note: done.length ? `Read ${done.join(", ")} lines.` : undefined, error });
}
