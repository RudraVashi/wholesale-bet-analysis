import "server-only";
import { CHEAT_ATTRIBUTION, CHEAT_SOURCE_URL, CHEAT_SPORTS, normalizeCheatRow } from "@/lib/cheat-sheet";
import { readJson, writeJson } from "@/lib/server/cache";
import { PrizePicksApiError, TASK, ppGet } from "@/lib/server/prizepicks-api";
import type { ApiErrorInfo, CheatRow, CheatSheet, CheatSheetPayload } from "@/lib/types";

/**
 * The free public cheat sheet: keyless, spends no credits. It is rebuilt every
 * 10 minutes, so each sport is read at most once per 10 minutes and kept in .cache/.
 */

const TTL_MS = 10 * 60 * 1000;
/** A "check again" reads past the cache, but no more than once a minute per sport. */
const FORCE_MIN_MS = 60 * 1000;

type Stamped = { fetchedAt: number; data: CheatSheet };
type RawSheet = {
  generated_at?: string;
  prices_as_of?: string;
  attribution?: string;
  rows?: Record<string, unknown>[];
};

const keyFor = (sport: string) => `cheat-${sport}`;

async function readSport(sport: string, fresh: boolean): Promise<CheatSheet> {
  const cached = await readJson<Stamped>(keyFor(sport));
  if (cached && Date.now() - cached.fetchedAt < (fresh ? FORCE_MIN_MS : TTL_MS)) return cached.data;
  try {
    const { body } = await ppGet<RawSheet>(`/prizepicks-plays-today/board.json?sport=${encodeURIComponent(sport)}`, {
      task: TASK.cheatSheet,
      auth: false,
    });
    const rows = (body.rows ?? [])
      .map((r) => normalizeCheatRow(r))
      .filter((r): r is CheatRow => r !== null);
    const sheet: CheatSheet = {
      sport,
      generatedAt: body.generated_at ?? null,
      pricesAsOf: body.prices_as_of ?? null,
      fetchedAt: new Date().toISOString(),
      rows,
    };
    await writeJson<Stamped>(keyFor(sport), { fetchedAt: Date.now(), data: sheet });
    return sheet;
  } catch (err) {
    const info: ApiErrorInfo =
      err instanceof PrizePicksApiError
        ? err.info
        : { code: "unknown", message: err instanceof Error ? `Cheat sheet unavailable: ${err.message}` : "Cheat sheet unavailable" };
    return cached
      ? { ...cached.data, error: info }
      : { sport, generatedAt: null, pricesAsOf: null, fetchedAt: null, rows: [], error: info };
  }
}

export async function getCheatSheets(fresh = false): Promise<CheatSheetPayload> {
  const sheets = await Promise.all(CHEAT_SPORTS.map((s) => readSport(s, fresh)));
  return { sheets, attribution: CHEAT_ATTRIBUTION, sourceUrl: CHEAT_SOURCE_URL };
}
