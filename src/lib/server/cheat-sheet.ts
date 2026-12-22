import "server-only";
import { CHEAT_ATTRIBUTION, CHEAT_SOURCE_URL, CHEAT_SPORTS, dated, normalizeCheatRow, settleSheet, type FirstSeen } from "@/lib/cheat-sheet";
import { discountsOn } from "@/lib/discount";
import { findPrices, priceSheetRow } from "@/lib/extra-books";
import { sheetWithReadings, worthKey, worthWhenSeen } from "@/lib/readings";
import { appsSeen } from "@/lib/server/apps";
import { readJson, writeJson } from "@/lib/server/cache";
import { namesIn, onlyOnBoard, teamIndex, withBoard } from "@/lib/full-board";
import { allFeeds, extraBooksHealth, extraIndex, readFullBoard, wantedLeagues } from "@/lib/server/extra-books";
import { priceOptions } from "@/lib/server/learn";
import { PrizePicksApiError, TASK, ppGet } from "@/lib/server/prizepicks-api";
import { readReadings, readWorths } from "@/lib/server/readings";
import { readShown } from "@/lib/server/shown";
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

type Stamped = { fetchedAt: number; data: CheatSheet; seen?: FirstSeen };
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
    const listed = (body.rows ?? [])
      .map((r) => normalizeCheatRow(r))
      .filter((r): r is CheatRow => r !== null);
    const fetchedAt = new Date().toISOString();
    const { rows, seen } = dated(listed, cached?.seen ?? {}, body.generated_at ?? fetchedAt);
    const sheet: CheatSheet = {
      sport,
      generatedAt: body.generated_at ?? null,
      pricesAsOf: body.prices_as_of ?? null,
      fetchedAt,
      rows,
    };
    await writeJson<Stamped>(keyFor(sport), { fetchedAt: Date.now(), data: sheet, seen });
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

/**
 * Every sport's sheet with the rest of PrizePicks' board added (see lib/full-board), priced by the
 * extra books where they price the player's stat (see priceSheetRow), each player's numbers checked
 * against one another (see settleSheet). Reading this never reads the extra books or the board
 * themselves: /api/cheat-sheet and the check before games do that.
 */
export async function getCheatSheets(fresh = false): Promise<CheatSheetPayload> {
  const read = await Promise.all(CHEAT_SPORTS.map((s) => readSport(s, fresh)));
  const now = Date.now();
  const [index, opts, board, feeds, readings] = await Promise.all([
    extraIndex(now).catch(() => null),
    priceOptions(),
    readFullBoard(now).catch(() => ({})),
    allFeeds().catch(() => []),
    readReadings(now).catch(() => ({})),
  ]);
  const [teams, named] = [teamIndex(feeds), namesIn(read.flatMap((r) => r.sheet.rows))];
  const priced = read.map(({ sheet }) => {
    const all = withBoard(sheet, board, teams, named, now);
    return {
      ...all,
      rows: settleSheet(
        sheetWithReadings(all.rows, readings, all.generatedAt ?? all.fetchedAt).map((r) => priceSheetRow(r, index ? findPrices(index, r) : [], opts)),
        opts.spreads,
      ),
    };
  });
  // Fresh readings are saved for the Track record; a failed save never costs the board its prices. The
  // list's own lines only: the rest of the board would make each day's file several times the size.
  const justRead = priced.filter((_, i) => read[i]!.fresh).map((s) => ({ ...s, rows: s.rows.filter((r) => !onlyOnBoard(r)) }));
  if (justRead.length) await recordSheets(justRead).catch(() => undefined);
  // Each priced line carries the first price saved for it, so pages can show how the market moved.
  // And what it was worth when the list saw PrizePicks' number, to tell one left behind from one changed since.
  const [open, worths, shown] = await Promise.all([
    openPrices(priced.flatMap((s) => s.rows)).catch(() => new Map<string, { fair: number; at: string; to: number }>()),
    readWorths(),
    readShown(now),
  ]);
  const sheets = priced.map((s) => ({
    ...s,
    rows: s.rows.map((r) => {
      const o = open.get(trackKey(r));
      const was = r.tier === "standard" ? worthWhenSeen(worths, worthKey(r), r.seenAt ?? s.generatedAt ?? s.fetchedAt) : null;
      return { ...r, ...(o ? { open: o } : {}), ...(was != null ? { was } : {}) };
    }),
  }));
  const rows = sheets.flatMap((s) => s.rows);
  const books = await extraBooksHealth(wantedLeagues(rows, now), now).catch(() => undefined);
  const discounts = discountsOn({ board, rows, index, opts, now });
  const apps = index && (await appsSeen(index, opts, now).catch(() => null));
  return { sheets, attribution: CHEAT_ATTRIBUTION, sourceUrl: CHEAT_SOURCE_URL, ...(books ? { books } : {}), ...(discounts ? { discounts } : {}), ...(apps ? { apps } : {}), shown };
}
