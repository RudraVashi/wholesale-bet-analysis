/**
 * A player's stat as a distribution rather than a hit count.
 *
 * Counting how often a player cleared a line throws away how far they cleared
 * it by: 9 of 10 games over 14.5 says the same whether they scored 15 or 30.
 * Fitting the recent average and spread, then reading the chance off the
 * distribution, uses every game's number. Count stats (rebounds, assists,
 * shots) use a negative binomial, which allows for more spread than a
 * Poisson; large or signed stats (points, yards, fantasy score) use a normal
 * curve with a continuity correction. Backtested in scripts/backtest.ts.
 */

export interface StatFit {
  /** Recency-weighted average. */
  mean: number;
  /** Recency-weighted spread (variance), steadied on thin samples. */
  variance: number;
  /** Effective number of games after recency weighting. */
  nEff: number;
  kind: "count" | "normal";
}

/** Counts this large or larger read better as a normal curve. */
const COUNT_MAX_MEAN = 40;
/** Spread prior for count stats: variance about 1.3× the mean, worth this many games. */
const DISPERSION_PRIOR = 1.3;
const DISPERSION_PRIOR_GAMES = 6;

/** Fits values (newest first), each game weighted half as much every `halfLife` games back. */
export function fitStat(values: number[], halfLife: number): StatFit | null {
  if (values.length < 3) return null;
  let w = 0;
  let w2 = 0;
  let s = 0;
  values.forEach((v, i) => {
    const wi = Math.pow(0.5, i / halfLife);
    w += wi;
    w2 += wi * wi;
    s += wi * v;
  });
  const mean = s / w;
  let ss = 0;
  values.forEach((v, i) => {
    ss += Math.pow(0.5, i / halfLife) * (v - mean) ** 2;
  });
  const nEff = (w * w) / w2;
  // Unbiased weighted variance.
  const raw = nEff > 1 ? (ss / w) * (nEff / (nEff - 1)) : 0;
  const integer = values.every((v) => Number.isInteger(v));
  const nonNeg = values.every((v) => v >= 0);
  const kind: StatFit["kind"] = integer && nonNeg && mean < COUNT_MAX_MEAN ? "count" : "normal";
  let variance: number;
  if (kind === "count") {
    const m = Math.max(mean, 0.05);
    // Dispersion (variance / mean) pulled toward a typical value on thin samples.
    const d = (nEff * (raw / m) + DISPERSION_PRIOR_GAMES * DISPERSION_PRIOR) / (nEff + DISPERSION_PRIOR_GAMES);
    variance = Math.max(d, 1) * m;
  } else {
    variance = Math.max(raw, 1e-6);
  }
  return { mean, variance, nEff, kind };
}

function normCdf(z: number): number {
  // Abramowitz-Stegun 7.1.26, |error| < 1.5e-7.
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-(z * z) / 2);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** P(X ≤ k) for a count with this mean and variance (negative binomial, or Poisson at the floor). */
function countCdf(mean: number, variance: number, k: number): number {
  if (k < 0) return 0;
  const m = Math.max(mean, 0.05);
  let p: number;
  let step: (j: number) => number;
  if (variance <= m * 1.0001) {
    p = Math.exp(-m);
    step = (j) => m / j;
  } else {
    const r = (m * m) / (variance - m);
    const q = m / (r + m);
    p = Math.pow(1 - q, r);
    step = (j) => ((j - 1 + r) / j) * q;
  }
  let cdf = p;
  for (let j = 1; j <= k; j++) {
    p *= step(j);
    cdf += p;
  }
  return Math.min(1, cdf);
}

/**
 * Chance the stat goes over `line`, ignoring pushes (as PrizePicks does): on a
 * whole-number line, P(over) / (P(over) + P(under)).
 */
export function probOver(fit: StatFit, line: number): number {
  let over: number;
  let under: number;
  if (fit.kind === "count") {
    const fl = Math.floor(line);
    const atOrBelow = countCdf(fit.mean, fit.variance, fl);
    over = 1 - atOrBelow;
    under = Number.isInteger(line) ? countCdf(fit.mean, fit.variance, fl - 1) : atOrBelow;
  } else {
    const sd = Math.sqrt(fit.variance);
    const half = Number.isInteger(line) ? 0.5 : 0;
    over = 1 - normCdf((line + half - fit.mean) / sd);
    under = normCdf((line - half - fit.mean) / sd);
  }
  const total = over + under;
  const p = total > 0 ? over / total : 0.5;
  return Math.min(0.995, Math.max(0.005, p));
}

/**
 * The mean that makes P(over `line`) equal `chance`, with the fit's shape
 * (its dispersion for counts, its spread for normal stats). Used to read the
 * market's view of a player off one priced line.
 */
export function meanForChance(fit: StatFit, line: number, chance: number): number {
  const shape = (m: number): StatFit =>
    fit.kind === "count" ? { ...fit, mean: m, variance: (fit.variance / Math.max(fit.mean, 0.05)) * Math.max(m, 0.05) } : { ...fit, mean: m };
  let lo = fit.kind === "count" ? 0.01 : fit.mean - 10 * Math.sqrt(fit.variance);
  let hi = Math.max(fit.mean, line) * 3 + 10 * Math.sqrt(fit.variance) + 5;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (probOver(shape(mid), line) < chance) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * The market's chance at another line of the same player and stat: the mean
 * implied by the priced line, with the shape fitted from the player's logs.
 * This is how books price alternate lines off their main one.
 */
export function chanceAtLine(fit: StatFit, pricedLine: number, pricedChance: number, line: number): number {
  const m = meanForChance(fit, pricedLine, pricedChance);
  const shaped: StatFit =
    fit.kind === "count" ? { ...fit, mean: m, variance: (fit.variance / Math.max(fit.mean, 0.05)) * Math.max(m, 0.05) } : { ...fit, mean: m };
  return probOver(shaped, line);
}

// ---------------------------------------------------------------------------
// The desk's history estimate

/** Recent games count most: a game this many back counts half as much as the last one. */
export const HALF_LIFE_GAMES = 20;
/** Pseudo-games at 50% that keep the hit count honest on short records. */
export const PRIOR_GAMES = 4;
/** Share of the distribution model in the blend (log-odds); the rest is the hit count. */
export const DIST_SHARE = 0.6;

const clampP = (p: number) => Math.min(0.995, Math.max(0.005, p));
const lg = (p: number) => Math.log(clampP(p) / (1 - clampP(p)));
const unlg = (z: number) => 1 / (1 + Math.exp(-z));

/** Recency-weighted share of games over the line (pushes skipped), shrunk toward 50%. Values newest first. */
export function countChance(values: number[], line: number): number {
  let wHits = PRIOR_GAMES / 2;
  let wAll = PRIOR_GAMES;
  values.forEach((v, i) => {
    if (v === line) return;
    const w = Math.pow(0.5, i / HALF_LIFE_GAMES);
    wAll += w;
    if (v > line) wHits += w;
  });
  return wHits / wAll;
}

/**
 * The distribution's chance, with the average rebuilt from a per-minute rate
 * times expected minutes when every game has minutes: a role change shows up
 * in minutes before it shows in the averages. Values and minutes newest first.
 */
export function distChance(values: number[], minutes: number[] | null, line: number): number | null {
  const fit = fitStat(values, HALF_LIFE_GAMES);
  if (!fit) return null;
  if (!minutes || minutes.length !== values.length || minutes.length < 5 || minutes.some((m) => !(m > 0))) {
    return probOver(fit, line);
  }
  const rate = fitStat(
    values.map((v, i) => v / minutes[i]!),
    HALF_LIFE_GAMES,
  );
  const recent = minutes.slice(0, 5).reduce((a, b) => a + b, 0) / 5;
  const season = fitStat(minutes, HALF_LIFE_GAMES)?.mean ?? recent;
  // Lean on the last 5 games' minutes, but not all the way: one odd game shouldn't move it much.
  const expected = 0.6 * recent + 0.4 * season;
  const mean = rate ? rate.mean * expected : fit.mean;
  const scaled: StatFit =
    fit.kind === "count" ? { ...fit, mean, variance: (fit.variance / Math.max(fit.mean, 0.05)) * Math.max(mean, 0.05) } : { ...fit, mean };
  return probOver(scaled, line);
}

/**
 * The desk's history estimate for going over `line`: 60% distribution model
 * (with minutes) and 40% hit count, averaged in log-odds. In the backtest
 * (scripts/backtest.ts, 74,000 player games) it beat the hit count alone in
 * every league and line type, and fixed the hit count's habit of overrating
 * demons. Values (and minutes) newest first.
 */
export function historyChance(values: number[], minutes: number[] | null, line: number): number | null {
  if (!values.length) return null;
  const count = countChance(values, line);
  const dist = distChance(values, minutes, line);
  if (dist == null) return count;
  return unlg(DIST_SHARE * lg(dist) + (1 - DIST_SHARE) * lg(count));
}
