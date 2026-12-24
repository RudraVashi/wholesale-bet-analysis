/**
 * Moving a price to another number. When the books hang 27.5 and PrizePicks has 25.5, the
 * books' price still says what More 25.5 is worth: find the average that makes their price
 * right at 27.5, then read the chance at 25.5 off a player's usual spread around it.
 *
 * Each stat's spread is a count distribution with variance c × average^b, fitted to
 * sportsbook closing prices and final stats (78 NBA, 44 NFL and 60 NHL games, Nov 26 to
 * Dec 14 2026). On games held back from the fit, chances moved 1 to 3 steps (or up to 30%
 * on big numbers) came true as priced: said 62.5% / hit 61.8% (NBA), 62.3 / 63.9 (NFL),
 * 85.3 / 87.4 (NHL). The books' own alternate lines agree with it to within a couple of
 * points once their margin is off. First-quarter points were fitted the same way to 1,474
 * closing prices in 151 NBA games (Nov 24 to Dec 20): moved one or two steps, those said
 * 67.7 and hit 68.1. Pure and client-safe.
 */
import { canonStatKey } from "@/lib/research";

/** How far a player's stat strays from their average: variance = c × average^b. */
export interface Spread {
  c: number;
  b: number;
}

/**
 * [c, b, certainty] per league and stat. Certainty is the curvature of the fit's total
 * log loss in ln c: how much new results have to say before c moves (see lib/learn).
 */
const FITTED: Record<string, Record<string, [number, number, number]>> = {
  NBA: {
    points: [6.74, 0.7, 184],
    rebounds: [1.03, 1.15, 563],
    assists: [0.914, 1.15, 813],
    "3ptmade": [1.11, 1.15, 1000],
    ptsrebsasts: [10.3, 0.6, 230],
    ptsrebs: [9.59, 0.6, 217],
    ptsasts: [8.73, 0.6, 196],
    rebsasts: [1.76, 0.85, 315],
    blockedshots: [1.21, 1, 192],
    steals: [1.03, 0.85, 426],
    blksstls: [1.53, 0.85, 39],
    "1qpoints": [4.74, 0.7, 296],
  },
  NFL: {
    passyards: [21.7, 1, 26],
    passtds: [0.95, 1.15, 118],
    passattempts: [8.6, 0.6, 34],
    passcompletions: [0.238, 1.6, 37],
    interceptions: [1.05, 1.3, 255],
    longestcompletion: [31.4, 0.6, 14],
    passrushyds: [21.2, 1, 27],
    rushyards: [26.3, 1, 12],
    rushattempts: [1.14, 1.3, 118],
    longestrush: [11.6, 0.7, 16],
    rushrecyds: [5.52, 1.3, 24],
    receivingyards: [21.5, 1, 26],
    receptions: [1.04, 1, 670],
    longestreception: [8.43, 1, 34],
    anytimetds: [1.23, 1.3, 319],
    fgmade: [1.03, 0.7, 72],
    kickingpoints: [3.81, 0.7, 22],
    tacklesast: [1.12, 1, 187],
    sacks: [0.909, 0.85, 386],
  },
  NHL: {
    goals: [0.901, 0.85, 523],
    points: [1, 1, 2498],
    assists: [1.13, 1.15, 2309],
    shotsongoal: [0.967, 1.15, 879],
    blockedshots: [0.855, 1.3, 49],
    goaliesaves: [0.928, 1.3, 38],
    powerplaypoints: [1.17, 1.15, 1055],
  },
};

/** PrizePicks' names for the fitted stats, for pages that list them. */
const STAT_NAMES: Record<string, string> = {
  points: "Points",
  rebounds: "Rebounds",
  assists: "Assists",
  "3ptmade": "3-PT Made",
  ptsrebsasts: "Pts+Rebs+Asts",
  ptsrebs: "Pts+Rebs",
  ptsasts: "Pts+Asts",
  rebsasts: "Rebs+Asts",
  blockedshots: "Blocked Shots",
  steals: "Steals",
  blksstls: "Blks+Stls",
  "1qpoints": "1Q Points",
  passyards: "Pass Yards",
  passtds: "Pass TDs",
  passattempts: "Pass Attempts",
  passcompletions: "Pass Completions",
  interceptions: "Interceptions",
  longestcompletion: "Longest Completion",
  passrushyds: "Pass+Rush Yards",
  rushyards: "Rush Yards",
  rushattempts: "Rush Attempts",
  longestrush: "Longest Rush",
  rushrecyds: "Rush+Rec Yards",
  receivingyards: "Receiving Yards",
  receptions: "Receptions",
  longestreception: "Longest Reception",
  anytimetds: "Touchdowns",
  fgmade: "Field Goals Made",
  kickingpoints: "Kicking Points",
  tacklesast: "Tackles+Assists",
  sacks: "Sacks",
  goals: "Goals",
  shotsongoal: "Shots on Goal",
  goaliesaves: "Goalie Saves",
  powerplaypoints: "Power Play Points",
};

export const statName = (stat: string) => STAT_NAMES[canonStatKey(stat)] ?? stat;

/** Learned changes to the fitted spreads: "LEAGUE|stat" to a multiplier on c. */
export type SpreadTuning = Record<string, number>;

export const spreadKey = (league: string, stat: string) => `${league.toUpperCase()}|${canonStatKey(stat)}`;

/** The spread for a stat, or null when it hasn't been tested (other leagues, unlisted stats): those prices are never moved. */
export function spreadFor(league: string, stat: string, tuning?: SpreadTuning | null): Spread | null {
  const f = FITTED[league.toUpperCase()]?.[canonStatKey(stat)];
  if (!f) return null;
  return { c: f[0] * (tuning?.[spreadKey(league, stat)] ?? 1), b: f[1] };
}

/** How sure the fitted c is, for weighing new results against it. */
export function spreadCertainty(league: string, stat: string): number | null {
  return FITTED[league.toUpperCase()]?.[canonStatKey(stat)]?.[2] ?? null;
}

/** Every league and stat with a fitted spread. */
export const fittedSpreads = () =>
  Object.entries(FITTED).flatMap(([league, stats]) => Object.keys(stats).map((stat) => ({ league, stat })));

const varianceOf = (s: Spread, mean: number) => s.c * Math.pow(Math.max(mean, 0.01), s.b);

/** Chance of `k` or fewer, for a count with this average and variance: negative binomial above the average, binomial below it. */
function atOrBelow(mean: number, variance: number, k: number): number {
  if (k < 0) return 0;
  const m = Math.max(mean, 0.01);
  if (variance < m * 0.9995) {
    const q = 1 - Math.max(variance, m * 0.25) / m;
    const n = m / q;
    let term = Math.pow(1 - q, n);
    let total = term;
    let below = term;
    // `n` needn't be whole, so the terms are summed and scaled to 1.
    for (let j = 1; j < n + 1; j += 1) {
      term *= ((n - j + 1) / j) * (q / (1 - q));
      if (!(term > 1e-16)) {
        if (j > m) break;
        if (!(term > 0)) break;
      }
      total += term;
      if (j <= k) below += term;
    }
    return Math.min(1, below / total);
  }
  let term: number;
  let next: (j: number) => number;
  if (variance > m * 1.0005) {
    const r = (m * m) / (variance - m);
    const q = m / (r + m);
    term = Math.pow(1 - q, r);
    next = (j) => ((j - 1 + r) / j) * q;
  } else {
    term = Math.exp(-m);
    next = (j) => m / j;
  }
  let sum = term;
  for (let j = 1; j <= k; j += 1) {
    term *= next(j);
    sum += term;
  }
  return Math.min(1, sum);
}

/** Chances are kept off 0 and 1: nothing is certain, and log-odds need room. */
const clampChance = (p: number) => Math.min(0.995, Math.max(0.005, p));

/** Chance of More at `line` for a player averaging `mean`, pushes left out as PrizePicks does. */
export function overAt(mean: number, line: number, spread: Spread): number {
  const v = varianceOf(spread, mean);
  const fl = Math.floor(line);
  const le = atOrBelow(mean, v, fl);
  const over = 1 - le;
  const under = Number.isInteger(line) ? atOrBelow(mean, v, fl - 1) : le;
  const total = over + under;
  return total > 0 ? clampChance(over / total) : 0.5;
}

const cache = new Map<string, number>();
function remember(key: string, make: () => number): number {
  const hit = cache.get(key);
  if (hit != null) return hit;
  const v = make();
  if (cache.size > 30_000) cache.clear();
  cache.set(key, v);
  return v;
}

/** The average the market implies: the one that makes More at `line` worth `over`. */
export function impliedMean(line: number, over: number, spread: Spread): number {
  const p = clampChance(over);
  return remember(`m|${spread.c.toFixed(4)}|${spread.b}|${line}|${p.toFixed(5)}`, () => {
    let lo = 0.01;
    let hi = line * 3 + 12;
    for (let i = 0; i < 44; i += 1) {
      const mid = (lo + hi) / 2;
      if (overAt(mid, line, spread) < p) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  });
}

/** A price of `over` at `from`, as the chance of More at `to`. */
export function moveChance(from: number, over: number, to: number, spread: Spread): number {
  if (from === to) return over;
  return remember(`o|${spread.c.toFixed(4)}|${spread.b}|${from}|${to}|${clampChance(over).toFixed(5)}`, () =>
    overAt(impliedMean(from, over, spread), to, spread),
  );
}

/** How far apart two numbers are, in the stat's own spread (1 = one standard deviation). */
export function distance(from: number, to: number, spread: Spread): number {
  return Math.abs(to - from) / Math.sqrt(varianceOf(spread, Math.max(0.3, (from + to) / 2)));
}

/** Past this many standard deviations a moved price says more about the curve than the player. */
export const MAX_DISTANCE = 2.5;

/**
 * Error a move adds, in log-odds. Books hanging different numbers at the same moment
 * disagree by about this much more than books at the same one (77,000 pairs: 0.04 at the
 * same number, 0.08 a step or two away, 0.11 near one standard deviation), with no lean
 * either way, and the books' alternate lines sit the same distance from it.
 */
export function moveNoise(dist: number): number {
  return dist > 0 ? 0.05 + 0.06 * dist : 0;
}
