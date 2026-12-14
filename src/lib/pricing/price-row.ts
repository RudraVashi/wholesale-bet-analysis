import { evFromDecimal, kellyFraction, netDecimal } from "@/lib/pricing/ev";
import {
  dedupeQuotes,
  fairAtLine,
  fairPoints,
  type FairEstimate,
  type FairOptions,
  type FairPoint,
} from "@/lib/pricing/fair";
import { findEntry } from "@/lib/pricing/pickem";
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
  fair: number;
  /** Fair minus break-even, in probability units. Null when the payout is unpublished (goblin/demon). */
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
}

export function fairOptions(settings: DeskSettings): FairOptions {
  return {
    method: settings.devigMethod,
    weights: settings.bookWeights,
    includeStale: settings.includeStale,
    allowInterpolation: settings.allowInterpolation,
  };
}

function opportunitiesFor(
  quotes: Quote[],
  points: FairPoint[],
  settings: DeskSettings,
): Opportunity[] {
  const out: Opportunity[] = [];
  for (const q of dedupeQuotes(quotes)) {
    if (q.stale && !settings.includeStale) continue;
    // Extra-book prices are read every 30 minutes to 3 hours: good for fair value, too old to bet into.
    if (q.via) continue;
    const net = netDecimal(q, settings.fees);
    if (net == null) continue;
    // Leave-one-out: a venue's price is never judged against itself.
    const fair = fairAtLine(
      points.filter((p) => p.book !== q.book),
      q.line,
      { allowInterpolation: settings.allowInterpolation },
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
  const points = fairPoints(row.quotes, fairOptions(settings));
  const fair = fairAtLine(points, row.line, {
    allowInterpolation: settings.allowInterpolation,
  });
  const entry = findEntry(payouts, settings.entryKey);
  const standard = row.tier === "standard";
  const breakEven = standard && entry ? entry.breakEven : null;

  const legs: PickemLeg[] = [];
  if (fair) {
    if (row.canMore) {
      legs.push({ side: "over", fair: fair.over, edge: breakEven != null ? fair.over - breakEven : null });
    }
    if (row.canLess) {
      legs.push({ side: "under", fair: fair.under, edge: breakEven != null ? fair.under - breakEven : null });
    }
  }
  const bestLeg =
    legs.length === 0
      ? null
      : legs.reduce((a, b) => ((b.edge ?? b.fair) > (a.edge ?? a.fair) ? b : a));

  const opportunities = opportunitiesFor(row.quotes, points, settings);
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
  };
}
