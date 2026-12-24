import type { AvailabilityReport } from "@/lib/availability";
import type { AppLine } from "@/lib/apps";
import { indexFeeds, type ExtraIndex, type PriceOptions } from "@/lib/extra-books";
import { gameDay } from "@/lib/format";
import { boardAhead } from "@/lib/full-board";
import { gatherLines } from "@/lib/gather";
import { judgedLines, pricedSheets, withWas } from "@/lib/moment";
import { barsFrom, type Bars, type Judged } from "@/lib/plain";
import type { SavedLeague } from "@/lib/propline";
import { withWorths, type Worths } from "@/lib/readings";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { noteShown, type Shown } from "@/lib/shown";
import type { CheatSheet, PayoutTable } from "@/lib/types";

/**
 * The desk run again over its own price log: what it saw at each look, judged by the code that judges live lines (see
 * lib/moment). It's how an idea is tried on what really was there to play, minute by minute, and how the desk checks
 * itself the morning after. A replay knows nothing of the free list, of lines bought from PrizePicks or of your own
 * picks: PropLine's board has every normal line, and yours only decide which side a page keeps to. Pure.
 */

/** What else a chance hangs on, as the desk had it: saved in the log whenever it changes. */
export interface DeskRules {
  price: PriceOptions;
  payouts: PayoutTable;
  minEdge: number;
  minEv: number;
  reports: AvailabilityReport[];
}

/** What the desk made of a league at one look. */
export interface Look {
  at: number;
  league: string;
  judged: Judged[];
  bars: Bars;
  index: ExtraIndex;
  opts: PriceOptions;
  /** The other apps' lines as they were last read. */
  apps: AppLine[];
}

export interface Replayer {
  rules(r: DeskRules): void;
  apps(read: { at: string; lines: AppLine[] }): void;
  /** A read of the league, and the look that followed it. Null before the desk had any rules to go by. */
  look(saved: SavedLeague, now: number): Look | null;
}

/** One league through a day. `day`: only lines of games on it (US Eastern) are looked at. */
export function replayer(league: string, day?: string): Replayer {
  let rules: DeskRules | null = null;
  let shown: Shown = {};
  let worths: Worths = {};
  let apps: AppLine[] = [];
  const wanted = <T extends { startsAt: string | null }>(xs: T[]): T[] => (day ? xs.filter((x) => x.startsAt != null && gameDay(x.startsAt) === day) : xs);
  const empty: CheatSheet = { sport: league.toLowerCase(), generatedAt: null, pricesAsOf: null, fetchedAt: null, rows: [] };

  return {
    rules: (r) => void (rules = r),
    apps: (read) => void (apps = wanted(read.lines)),
    look(saved, now) {
      if (!rules) return null;
      const { price: opts, payouts, minEdge, minEv, reports } = rules;
      const feeds = saved.feed ? [{ ...saved.feed, props: wanted(saved.feed.props) }] : [];
      const board = saved.board ? boardAhead([{ [league]: { ...saved.board, offers: wanted(saved.board.offers) } }], now) : {};
      const index = indexFeeds(feeds, now);
      const sheets = pricedSheets([empty], { board, feeds, index, readings: {}, opts, now }).map((s) => withWas(s, worths));
      const { candidates } = gatherLines({ sheets, boards: [], settings: { ...DEFAULT_SETTINGS, minEdge, minEv }, payouts, now });
      const bars = barsFrom(payouts, minEdge, minEv);
      const { judged } = judgedLines(candidates, { shown, yours: new Map(), reports, bars, now });
      shown = noteShown(shown, judged, now) ?? shown;
      worths = withWorths(worths, candidates, now);
      return { at: now, league, judged, bars, index, opts, apps };
    },
  };
}

/** Reads this close together are one look: the desk asks for a few games again before it says anything. */
export const ONE_LOOK_MS = 20_000;

/** The files that stand for a look of their own among a league's reads, in order of time: the last of each burst. */
export const looksIn = <T extends { at: number }>(reads: T[]): T[] => reads.filter((r, i) => !(reads[i + 1] && reads[i + 1]!.at - r.at <= ONE_LOOK_MS));
