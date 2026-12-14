import "server-only";
import { CHEAT_ATTRIBUTION, CHEAT_SOURCE_URL, CHEAT_SPORTS, normalizeCheatRow } from "@/lib/cheat-sheet";
import { findPrices, withExtraBooks, type BlendOptions } from "@/lib/extra-books";
import { mergeSettings, type DeskSettings } from "@/lib/settings";
import { readJson, writeJson } from "@/lib/server/cache";
import { extraBooksHealth, extraIndex, wantedLeagues } from "@/lib/server/extra-books";
import { readSyncedItem } from "@/lib/server/sync-store";
import { PrizePicksApiError, TASK, ppGet } from "@/lib/server/prizepicks-api";
import { openPrices, recordSheets } from "@/lib/server/track";
import { trackKey } from "@/lib/track";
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

/** One sport's sheet, and whether it was just read from the API (so it's saved for the Track record). */
async function readSport(sport: string, fresh: boolean): Promise<{ sheet: CheatSheet; fresh: boolean }> {
  const cached = await readJson<Stamped>(keyFor(sport));
  if (cached && Date.now() - cached.fetchedAt < (fresh ? FORCE_MIN_MS : TTL_MS)) return { sheet: cached.data, fresh: false };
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
    return { sheet, fresh: true };
  } catch (err) {
    const info: ApiErrorInfo =
      err instanceof PrizePicksApiError
        ? err.info
        : { code: "unknown", message: err instanceof Error ? `Cheat sheet unavailable: ${err.message}` : "Cheat sheet unavailable" };
    return {
      sheet: cached
        ? { ...cached.data, error: info }
        : { sport, generatedAt: null, pricesAsOf: null, fetchedAt: null, rows: [], error: info },
      fresh: false,
    };
  }
}

/** Your book weights and de-vig method, as last synced from your devices (defaults otherwise). */
async function blendOptions(): Promise<BlendOptions> {
  const item = await readSyncedItem("desk.settings.v1").catch(() => null);
  const s = mergeSettings((item?.value ?? null) as Partial<DeskSettings> | null);
  return { weights: s.bookWeights, method: s.devigMethod };
}

/**
 * Every sport's sheet with the extra books folded into its prices (when their keys are set).
 * Reading this never reads the extra books themselves: /api/cheat-sheet does that after answering.
 */
export async function getCheatSheets(fresh = false): Promise<CheatSheetPayload> {
  const read = await Promise.all(CHEAT_SPORTS.map((s) => readSport(s, fresh)));
  const now = Date.now();
  const index = await extraIndex(now).catch(() => null);
  const blend = index && index.size > 0 ? await blendOptions() : {};
  const priced = read.map(({ sheet }) =>
    index && index.size > 0 ? { ...sheet, rows: sheet.rows.map((r) => withExtraBooks(r, findPrices(index, r), blend)) } : sheet,
  );
  // Fresh readings are saved for the Track record; a failed save never costs the board its prices.
  const justRead = priced.filter((_, i) => read[i]!.fresh);
  if (justRead.length) await recordSheets(justRead).catch(() => undefined);
  // Each priced line carries the first price saved for it, so pages can show how the market moved.
  const open = await openPrices(priced.flatMap((s) => s.rows)).catch(() => new Map<string, { fair: number; at: string; to: number }>());
  const sheets = priced.map((s) => ({
    ...s,
    rows: s.rows.map((r) => {
      const o = open.get(trackKey(r));
      return o ? { ...r, open: o } : r;
    }),
  }));
  const books = await extraBooksHealth(wantedLeagues(sheets.flatMap((s) => s.rows), now), now).catch(() => undefined);
  return { sheets, attribution: CHEAT_ATTRIBUTION, sourceUrl: CHEAT_SOURCE_URL, ...(books ? { books } : {}) };
}
