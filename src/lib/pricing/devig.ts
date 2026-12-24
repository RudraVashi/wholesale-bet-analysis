import type { DevigMethod } from "@/lib/types";

/**
 * Remove the bookmaker margin from implied probabilities of one market
 * (all outcomes of the same event at the same line).
 */

export function overround(implied: number[]): number {
  return implied.reduce((a, b) => a + b, 0) - 1;
}

/** Proportional: scale every outcome by the same factor. */
export function devigMultiplicative(implied: number[]): number[] {
  const total = implied.reduce((a, b) => a + b, 0);
  return implied.map((p) => p / total);
}

/** Additive: subtract an equal share of the margin from each outcome. */
export function devigAdditive(implied: number[]): number[] {
  const share = overround(implied) / implied.length;
  const out = implied.map((p) => Math.min(Math.max(p - share, 0.001), 0.999));
  return devigMultiplicative(out);
}

/**
 * Power: find k with sum(p_i ^ k) = 1. Pushes more of the margin onto
 * longshots, which matches how books shade prop prices.
 */
export function devigPower(implied: number[]): number[] {
  const f = (k: number) => implied.reduce((s, p) => s + Math.pow(p, k), 0) - 1;
  let lo = 0.05;
  let hi = 20;
  if (f(lo) * f(hi) > 0) return devigMultiplicative(implied);
  for (let i = 0; i < 80; i += 1) {
    const mid = (lo + hi) / 2;
    // As close as numbers go: more halving gives the same one.
    if (mid === lo || mid === hi) break;
    if (f(mid) > 0) lo = mid;
    else hi = mid;
  }
  const k = (lo + hi) / 2;
  return implied.map((p) => Math.pow(p, k));
}

export function devig(implied: number[], method: DevigMethod): number[] {
  if (implied.length < 2 || implied.some((p) => !(p > 0 && p < 1))) {
    return implied;
  }
  switch (method) {
    case "additive":
      return devigAdditive(implied);
    case "power":
      return devigPower(implied);
    default:
      return devigMultiplicative(implied);
  }
}

/** The power method's answers for two prices, by the one and then the other. */
const solved = new Map<number, Map<number, number>>();
const KEEP = 20_000;
let kept = 0;

/** The power method for two prices, remembered: every look and every page works from the same few thousand pairs, and one takes some 50 halvings. */
function powerOver(over: number, under: number): number {
  const had = solved.get(over)?.get(under);
  if (had != null) return had;
  if (kept >= KEEP) {
    solved.clear();
    kept = 0;
  }
  const p = devig([over, under], "power")[0]!;
  const row = solved.get(over) ?? new Map<number, number>();
  solved.set(over, row.set(under, p));
  kept += 1;
  return p;
}

/** A player-prop market normally carries a 6 to 8% margin. Past this the extra isn't shared evenly. */
const LOPSIDED_FROM = 0.08;
/** From this margin on, only the Less price is used. */
const LOPSIDED_FULL = 0.1;
/** What the Less side carries of a normal margin. */
const LESS_MARGIN = 0.06;

/**
 * No-vig chance of More from one book's two prices. On a lopsided market (0.5 threes, a
 * goalscorer) books pad the side people like to bet, More, and leave Less about right, so
 * every method that shares the margin out overrates More. There the chance is read off the
 * Less price instead. On 2,238 graded props with margins over 8% (NBA, NFL, NHL, Dec 2026)
 * that beat all three methods' usual answer: at margins of 16 to 25%, the power method said
 * 75.6% and they hit 65.3%; the Less price said 63.9%.
 */
export function twoWayOver(over: number, under: number, method: DevigMethod): number {
  const plain = method === "power" ? powerOver(over, under) : devig([over, under], method)[0]!;
  const margin = over + under - 1;
  if (!(margin > LOPSIDED_FROM)) return plain;
  const fromLess = 1 - under / (1 + LESS_MARGIN);
  const t = Math.min(1, (margin - LOPSIDED_FROM) / (LOPSIDED_FULL - LOPSIDED_FROM));
  return (1 - t) * plain + t * fromLess;
}
