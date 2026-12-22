import { evFromDecimal, kellyFraction, netDecimal } from "@/lib/pricing/ev";
import {
  believable,
  dedupeQuotes,
  fairAtLine,
  fairPoints,
  type FairEstimate,
  type FairOptions,
  type FairPoint,
} from "@/lib/pricing/fair";
import { isCurrent, type FreshAt } from "@/lib/pricing/fresh";
import { spreadFor, type Spread } from "@/lib/pricing/move";
import { findEntry } from "@/lib/pricing/pickem";
import { counted, EARLY_KEEPS, kept, leaning } from "@/lib/pricing/trust";
import type { DeskSettings } from "@/lib/settings";
import type { PayoutTable, PropRow, Quote, Side } from "@/lib/types";

/** A straight bet at one venue, priced against a fair value that excludes that venue. */
export interface Opportunity {
  quote: Quote;
  netDecimal: number;
  fair: number;
  fairMethod: FairEstimate["method"];
  fairConfidence: FairEstimate["confidence"];
  fairBooks: string[];
  ev: number;
  kelly: number;
}

export interface PickemLeg {
  side: Side;
  /** The market's no-vig chance. */
  fair: number;
  /**
   * The chance the desk counts: the market's, discounted for how noisy and how early its prices are, and
   * for a number that went up after them (see pricing/trust). Goblins and demons count the market's chance: their lines aren't set at 50%.
   */
  counted: number;
  /** Counted chance minus break-even, in probability units. Null when the payout is unpublished (goblin/demon). */
  edge: number | null;
}

export interface PricedRow {
  row: PropRow;
  fair: FairEstimate | null;
  breakEven: number | null;
  legs: PickemLeg[];
  bestLeg: PickemLeg | null;
  opportunities: Opportunity[];
  bestBet: Opportunity | null;
  started: boolean;
  /** Share of the lean counted, for how early the prices are: 1 near the start. */
  kept?: number;
}

/** `fresh`: the game's start and the time now, to leave out prices too old for it. */
export function fairOptions(settings: DeskSettings, fresh?: FreshAt): FairOptions {
  return {
    method: settings.devigMethod,
    weights: settings.bookWeights,
    includeStale: settings.includeStale,
    allowInterpolation: settings.allowInterpolation,
    ...(fresh ? { fresh } : {}),
  };
}

/** Halves, quarters and other parts of a game have their own prices; the extra books and the fitted spreads are for full games. */
export const isFullGame = (period: string) => /^(full )?game$/i.test(period.trim());

/** The spread for moving prices to this row's number: the server's (with what it has learned), or the one the desk ships with. */
export function rowSpread(row: Pick<PropRow, "league" | "stat" | "period" | "spread">): Spread | null {
  if (!isFullGame(row.period)) return null;
  return row.spread !== undefined ? row.spread : spreadFor(row.league, row.stat);
}

/**
 * When the prices behind a row's fair value were read: the oldest one that counted. Null when
 * it has no fair value or their times aren't known.
 */
export function fairAsOf(p: Pick<PricedRow, "row" | "fair">): string | null {
  if (!p.fair) return null;
  const used = new Set(p.fair.sources.map((s) => `${s.book}|${s.line}`));
  return dedupeQuotes(p.row.quotes)
    .filter((q) => used.has(`${q.book}|${q.line}`))
    .map((q) => q.confirmedAt)
    .filter((t): t is string => Boolean(t))
    .reduce<string | null>((old, t) => (!old || Date.parse(t) < Date.parse(old) ? t : old), null);
}

function opportunitiesFor(
  quotes: Quote[],
  points: FairPoint[],
  settings: DeskSettings,
  fresh: FreshAt,
  spread: Spread | null,
): Opportunity[] {
  const out: Opportunity[] = [];
  for (const q of dedupeQuotes(quotes)) {
    if (q.stale && !settings.includeStale) continue;
    // A price its book was last seen offering hours ago may be gone.
    if (!isCurrent(q.confirmedAt, fresh)) continue;
    // Extra-book prices are read every 30 minutes to 3 hours: good for fair value, too old to bet into.
    if (q.via) continue;
    const net = netDecimal(q, settings.fees);
    if (net == null) continue;
    // Leave-one-out: a venue's price is never judged against itself.
    const fair = fairAtLine(
      points.filter((p) => p.book !== q.book),
      q.line,
      { allowInterpolation: settings.allowInterpolation, spread },
    );
    if (!fair) continue;
    const p = q.side === "over" ? fair.over : fair.under;
    out.push({
      quote: q,
      netDecimal: net,
      fair: p,
      fairMethod: fair.method,
      fairConfidence: fair.confidence,
      fairBooks: fair.books,
      ev: evFromDecimal(p, net),
      kelly: kellyFraction(p, net),
    });
  }
  return out.sort((a, b) => b.ev - a.ev);
}

/**
 * Standard, goblin and demon rows for one player and stat share the same venue
 * quotes. Flatten opportunities once per venue price, preferring the standard row.
 */
export function uniqueOpportunities(priced: PricedRow[]): { p: PricedRow; o: Opportunity }[] {
  const best = new Map<string, { p: PricedRow; o: Opportunity }>();
  const rank = (p: PricedRow, o: Opportunity) =>
    (p.row.tier === "standard" ? 2 : 0) + (p.row.line === o.quote.line ? 1 : 0);
  for (const p of priced) {
    for (const o of p.opportunities) {
      const k = [p.row.playerId ?? p.row.player, p.row.stat, p.row.period, o.quote.book, o.quote.side, o.quote.line].join("|");
      const prev = best.get(k);
      if (!prev || rank(p, o) > rank(prev.p, prev.o)) best.set(k, { p, o });
    }
  }
  return [...best.values()];
}

export function priceRow(
  row: PropRow,
  settings: DeskSettings,
  payouts: PayoutTable,
  now: number,
): PricedRow {
  const fresh: FreshAt = { now, startsAt: row.startsAt };
  const points = fairPoints(row.quotes, fairOptions(settings, fresh));
  const spread = rowSpread(row);
  const standard = row.tier === "standard";
  const read = fairAtLine(points, row.line, { allowInterpolation: settings.allowInterpolation, spread });
  const fair = read && standard && !believable(read) ? null : read;
  const entry = findEntry(payouts, settings.entryKey);
  const breakEven = standard && entry ? entry.breakEven : null;

  const legs: PickemLeg[] = [];
  let share = 1;
  if (fair) {
    if (standard) share = kept({ league: row.league, startsAt: row.startsAt, at: fairAsOf({ row, fair }) ?? now, books: fair.books.length }, row.fades);
    const over = standard ? leaning(counted(fair.over, fair.se).over, share * (row.early ? EARLY_KEEPS : 1)) : fair.over;
    const c = { over, under: 1 - over };
    if (row.canMore) {
      legs.push({ side: "over", fair: fair.over, counted: c.over, edge: breakEven != null ? c.over - breakEven : null });
    }
    if (row.canLess) {
      legs.push({ side: "under", fair: fair.under, counted: c.under, edge: breakEven != null ? c.under - breakEven : null });
    }
  }
  const bestLeg =
    legs.length === 0
      ? null
      : legs.reduce((a, b) => ((b.edge ?? b.counted) > (a.edge ?? a.counted) ? b : a));

  const opportunities = opportunitiesFor(row.quotes, points, settings, fresh, spread);
  const started = row.startsAt ? Date.parse(row.startsAt) <= now : false;

  return {
    row,
    fair,
    breakEven,
    legs,
    bestLeg,
    opportunities,
    bestBet: opportunities[0] ?? null,
    started,
    kept: share,
  };
}
