import type { PayoutEntry, PayoutTable } from "@/lib/types";

/**
 * PrizePicks entry math. Every leg on an entry shares one payout schedule,
 * so a leg is worth playing only when its true hit rate beats the per-leg
 * break-even of the entry type you are building.
 */

/** Official standard payout rates (help-center table, retrieved 2026-11-15). Used only when the live table can't be read. */
export const FALLBACK_PAYOUTS: PayoutTable = {
  sourceUrl: "https://www.prizepicks.com/help-center/payouts",
  retrievedAt: "2026-11-15",
  fallback: true,
  entries: [
    { entryType: "power", picks: 2, payouts: [{ hits: 2, multiplier: 3 }], breakEven: 0.57735 },
    { entryType: "power", picks: 3, payouts: [{ hits: 3, multiplier: 6 }], breakEven: 0.55032 },
    { entryType: "power", picks: 4, payouts: [{ hits: 4, multiplier: 10 }], breakEven: 0.56234 },
    { entryType: "power", picks: 5, payouts: [{ hits: 5, multiplier: 20 }], breakEven: 0.54928 },
    { entryType: "power", picks: 6, payouts: [{ hits: 6, multiplier: 37.5 }], breakEven: 0.54659 },
    { entryType: "flex", picks: 2, payouts: [{ hits: 2, multiplier: 2 }, { hits: 1, multiplier: 0.5 }], breakEven: 0.61803 },
    { entryType: "flex", picks: 3, payouts: [{ hits: 3, multiplier: 3 }, { hits: 2, multiplier: 1 }], breakEven: 0.57735 },
    { entryType: "flex", picks: 4, payouts: [{ hits: 4, multiplier: 6 }, { hits: 3, multiplier: 1.5 }], breakEven: 0.55032 },
    { entryType: "flex", picks: 5, payouts: [{ hits: 5, multiplier: 10 }, { hits: 4, multiplier: 2 }, { hits: 3, multiplier: 0.4 }], breakEven: 0.54253 },
    { entryType: "flex", picks: 6, payouts: [{ hits: 6, multiplier: 25 }, { hits: 5, multiplier: 2 }, { hits: 4, multiplier: 0.4 }], breakEven: 0.54206 },
  ],
};

export function entryKey(e: Pick<PayoutEntry, "entryType" | "picks">): string {
  return `${e.entryType}-${e.picks}`;
}

export function entryLabel(e: Pick<PayoutEntry, "entryType" | "picks">): string {
  return `${e.picks}-pick ${e.entryType === "power" ? "Power" : "Flex"}`;
}

export function findEntry(table: PayoutTable, key: string): PayoutEntry | undefined {
  return table.entries.find((e) => entryKey(e) === key);
}

/** P(exactly k legs hit), k = 0..n, for independent legs (Poisson-binomial). */
export function hitDistribution(probs: number[]): number[] {
  let dist = [1];
  for (const p of probs) {
    const next = new Array(dist.length + 1).fill(0);
    for (let k = 0; k < dist.length; k += 1) {
      next[k] += dist[k]! * (1 - p);
      next[k + 1] += dist[k]! * p;
    }
    dist = next;
  }
  return dist;
}

function multiplierFor(entry: PayoutEntry, hits: number): number {
  return entry.payouts.find((x) => x.hits === hits)?.multiplier ?? 0;
}

export interface EntryEval {
  entry: PayoutEntry;
  /** Expected return per 1 unit staked (1.00 = break-even). */
  expectedReturn: number;
  ev: number;
  dist: number[];
  pAll: number;
  /** P(entry returns more than the stake). */
  pProfit: number;
  /** Full-Kelly fraction of bankroll. */
  kelly: number;
}

export function evaluateEntry(probs: number[], entry: PayoutEntry): EntryEval {
  const dist = hitDistribution(probs);
  let expectedReturn = 0;
  let pProfit = 0;
  for (let k = 0; k < dist.length; k += 1) {
    const m = multiplierFor(entry, k);
    expectedReturn += dist[k]! * m;
    if (m > 1) pProfit += dist[k]!;
  }
  return {
    entry,
    expectedReturn,
    ev: expectedReturn - 1,
    dist,
    pAll: dist[dist.length - 1] ?? 0,
    pProfit,
    kelly: entryKelly(dist, entry),
  };
}

/**
 * Kelly for a multi-outcome entry: maximize E[log(1 + f·(m_k − 1))] over f.
 * The objective is concave in f, so a golden-section search is exact enough.
 */
export function entryKelly(dist: number[], entry: PayoutEntry): number {
  const growth = (f: number) => {
    let g = 0;
    for (let k = 0; k < dist.length; k += 1) {
      const m = multiplierFor(entry, k);
      const wealth = 1 + f * (m - 1);
      if (wealth <= 0) return -Infinity;
      g += dist[k]! * Math.log(wealth);
    }
    return g;
  };
  const expected = dist.reduce((s, p, k) => s + p * multiplierFor(entry, k), 0);
  if (expected <= 1) return 0;
  let a = 0;
  let b = 0.999;
  const r = (Math.sqrt(5) - 1) / 2;
  let c = b - r * (b - a);
  let d = a + r * (b - a);
  for (let i = 0; i < 100; i += 1) {
    if (growth(c) > growth(d)) b = d;
    else a = c;
    c = b - r * (b - a);
    d = a + r * (b - a);
  }
  return Math.max(0, (a + b) / 2);
}

/** Per-leg probability where an entry with identical legs breaks even. */
export function solveBreakEven(entry: PayoutEntry): number {
  let lo = 0.01;
  let hi = 0.99;
  for (let i = 0; i < 80; i += 1) {
    const mid = (lo + hi) / 2;
    const { expectedReturn } = evaluateEntry(new Array(entry.picks).fill(mid), entry);
    if (expectedReturn < 1) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Every entry type for this many legs, best expected value first. */
export function rankEntries(probs: number[], table: PayoutTable): EntryEval[] {
  return table.entries
    .filter((e) => e.picks === probs.length)
    .map((e) => evaluateEntry(probs, e))
    .sort((a, b) => b.ev - a.ev);
}
