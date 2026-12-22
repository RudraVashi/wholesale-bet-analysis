/**
 * How far to believe a record. A win rate says little by itself: not without the price, not from a
 * few picks, and not when it's the best of many. The rules here are the ones the desk grades itself
 * by, from "How to Use Statistics to Win on Prediction Markets" (@jasperbellx): score every
 * chance (Brier, log loss) next to the market's, count picks from one game together, ask how
 * many it takes before luck is ruled out, raise the bar when many groups are compared, and trust
 * the closing price before the results. Pure.
 */

/** A chance given, and what happened. `group`: the game, since picks on one game aren't separate tests. */
export interface Graded {
  p: number;
  hit: boolean;
  group: string;
}

const clamp = (p: number) => Math.min(0.995, Math.max(0.005, p));

/** Squared miss of a chance: 0 is perfect, and saying 50% every time scores 0.25. */
export const brierOf = (p: number, hit: boolean): number => (p - (hit ? 1 : 0)) ** 2;
/** Harder on a confident mistake. Saying 50% every time scores 0.693. */
export const logLossOf = (p: number, hit: boolean): number => -Math.log(hit ? clamp(p) : 1 - clamp(p));

export const mean = (xs: number[]): number => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);

/** An average with its error, counting everything from one group as one test. */
export interface Average {
  n: number;
  groups: number;
  mean: number;
  /** Standard error of the mean. */
  se: number;
  /** How many errors the average is from zero: 2 is the usual bar, 3 once several ideas have been tried. */
  t: number;
}

export function averageOf(items: { x: number; group: string }[]): Average | null {
  const n = items.length;
  if (n === 0) return null;
  const m = mean(items.map((i) => i.x));
  const by = new Map<string, number>();
  for (const i of items) by.set(i.group, (by.get(i.group) ?? 0) + i.x - m);
  const groups = by.size;
  if (groups < 2) return { n, groups, mean: m, se: Infinity, t: 0 };
  // The usual small-sample correction: few groups make the spread look tighter than it is.
  const se = (Math.sqrt([...by.values()].reduce((s, v) => s + v * v, 0)) / n) * Math.sqrt(groups / (groups - 1));
  return { n, groups, mean: m, se, t: se > 0 ? m / se : 0 };
}

/** Error scores of one set of chances: lower is better. */
export interface Scores {
  n: number;
  brier: number;
  logLoss: number;
}

export function scoresOf(items: Pick<Graded, "p" | "hit">[]): Scores | null {
  if (items.length === 0) return null;
  return { n: items.length, brier: mean(items.map((i) => brierOf(i.p, i.hit))), logLoss: mean(items.map((i) => logLossOf(i.p, i.hit))) };
}

/** Share of another forecaster's error that this one avoids: above 0 it's better, below it's worse. */
export const skillOver = (own: number, other: number): number => (other > 0 ? 1 - own / other : 0);

/** One-sided 1 in 100: what the paper asks of a result before calling it proof. */
export const SURE_Z = 2.33;

/** Picks it takes to show an average edge of `edge` (0.02 = 2 points) isn't luck, when each hits with chance `p`. Null without an edge. */
export function picksToProve(edge: number, p = 0.56, z = SURE_Z): number | null {
  if (!(edge > 0)) return null;
  return Math.ceil(((z * Math.sqrt(p * (1 - p))) / edge) ** 2);
}

/** How likely each number of hits is, from every pick's own chance (picks taken as separate). */
function hitCounts(chances: number[]): number[] {
  let dist = [1];
  for (const p of chances) {
    const next = new Array<number>(dist.length + 1).fill(0);
    dist.forEach((d, k) => {
      next[k]! += d * (1 - p);
      next[k + 1]! += d * p;
    });
    dist = next;
  }
  return dist;
}

/** With these chances, how often this many hits or more would come up, and this many or fewer. */
export function oddsOfHits(chances: number[], hits: number): { orMore: number; orFewer: number } {
  const dist = hitCounts(chances);
  const sum = (from: number, to: number) => dist.slice(Math.max(0, from), to + 1).reduce((s, x) => s + x, 0);
  return { orMore: Math.min(1, sum(hits, dist.length - 1)), orFewer: Math.min(1, sum(0, hits)) };
}

/** Upper tail of the normal curve (Abramowitz and Stegun 26.2.17, good to 7 decimals). */
function upperTail(z: number): number {
  if (z < 0) return 1 - upperTail(-z);
  const t = 1 / (1 + 0.2316419 * z);
  const poly = t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return (Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI)) * poly;
}

/**
 * The t a group has to reach when `groups` of them are compared: with 20 stats side by side, one
 * will look special by luck alone. Bonferroni's rule, two-sided 1 in 20 over all of them together.
 */
export function barFor(groups: number, overall = 0.05): number {
  const each = overall / Math.max(1, groups) / 2;
  let lo = 0;
  let hi = 8;
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2;
    if (upperTail(mid) > each) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
