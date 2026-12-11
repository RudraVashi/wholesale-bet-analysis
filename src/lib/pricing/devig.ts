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
