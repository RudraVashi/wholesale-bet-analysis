import { CORRELATION_PRIORS } from "@/lib/correlation-priors";
import { gameKey, normName } from "@/lib/pick";
import { canonStatKey, researchLeague, statValue, supportedStat, type GameLogEntry, type ResearchLeague } from "@/lib/research";
import type { Side } from "@/lib/types";

/**
 * How two legs move together, from box scores. Legs in one game share its
 * pace, score and script: a quarterback's passing yards and his receiver's
 * receiving yards rise together, and one player's points and his
 * points + rebounds + assists almost always do. PrizePicks pays a fixed table,
 * so legs that move together make an entry likelier to hit than its legs'
 * chances multiplied, and legs that pull apart make it less likely.
 *
 * Two sources, blended by how many games the pair has shared:
 *  - the pair's own shared games (teammates, opponents, or one player's two
 *    stats), as a Spearman rank correlation;
 *  - the pooled correlation for that kind of pair: the same two stats over
 *    every pair of players in the league with the same relation, from
 *    lib/correlation-priors.ts (built by scripts/correlation-backtest.ts).
 * Everything is on the latent normal scale the copula in lib/mvn.ts prices
 * with, and the backtest picks how hard to lean on the pair's own games.
 */

export type Relation = "same" | "teammates" | "opponents";

/** The pair's own games get weight n / (n + SHRINK_GAMES); the pooled value gets the rest. Set by the backtest. */
export const SHRINK_GAMES: Record<Relation, number> = { same: 60, teammates: 120, opponents: 120 };
/** Shared-game correlations need at least this many games. */
export const MIN_SHARED_GAMES = 4;
/** Correlations stay inside ±0.9: box scores can't support certainty. */
export const RHO_LIMIT = 0.9;

function ranks(v: number[]): number[] {
  const order = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(v.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]![0] === order[i]![0]) j++;
    const r = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) out[order[k]![1]] = r;
    i = j + 1;
  }
  return out;
}

function pearson(x: number[], y: number[]): number | null {
  const n = x.length;
  if (n < 3) return null;
  const mx = x.reduce((a, v) => a + v, 0) / n;
  const my = y.reduce((a, v) => a + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i]! - mx;
    const dy = y[i]! - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

/** Spearman's rank correlation (ties share their average rank). Null with under 4 pairs or no spread. */
export function spearman(x: number[], y: number[]): number | null {
  if (x.length !== y.length || x.length < 4) return null;
  return pearson(ranks(x), ranks(y));
}

/** Average ranks scaled to (0, 1), for normal scores: (rank − ½) / n. */
export function rankUnits(v: number[]): number[] {
  const n = v.length;
  return ranks(v).map((r) => (r - 0.5) / n);
}

/** The latent normal correlation that produces a given Spearman correlation. */
export const latentFromSpearman = (rs: number) => 2 * Math.sin((Math.PI * rs) / 6);

const clamp = (v: number, lim: number) => Math.max(-lim, Math.min(lim, v));

const before = (e: GameLogEntry, t: number | undefined) => t == null || Date.parse(e.date) < t;

/** The pairs of values from games the two played together (or one player's own games, for "same"). */
export function sharedValues(
  league: ResearchLeague,
  a: { stat: string; logs: GameLogEntry[] },
  b: { stat: string; logs: GameLogEntry[] },
  relation: Relation,
  until?: number,
): { x: number[]; y: number[] } {
  const x: number[] = [];
  const y: number[] = [];
  const byId = new Map<string, GameLogEntry>();
  if (relation !== "same") for (const e of b.logs) if (e.gameId) byId.set(e.gameId, e);
  for (const ea of a.logs) {
    if (!ea.gameId || ea.final === false || ea.postseason || !before(ea, until)) continue;
    const eb = relation === "same" ? ea : byId.get(ea.gameId);
    if (!eb || eb.final === false) continue;
    if (relation === "teammates" && !(ea.teamId && ea.teamId === eb.teamId)) continue;
    if (relation === "opponents" && !(ea.teamId && eb.teamId && ea.teamId !== eb.teamId)) continue;
    const va = statValue(league, a.stat, ea);
    const vb = statValue(league, b.stat, eb);
    if (va == null || vb == null) continue;
    x.push(va);
    y.push(vb);
  }
  return { x, y };
}

/** The key the pooled table files a stat pair under (order doesn't matter). */
export const pairKey = (statA: string, statB: string) => {
  const a = canonStatKey(statA);
  const b = canonStatKey(statB);
  return a < b ? `${a}|${b}` : `${b}|${a}`;
};

/** The pooled correlation for this kind of pair, or null when the table has none. */
export function pooledPrior(league: ResearchLeague, relation: Relation, statA: string, statB: string): number | null {
  return CORRELATION_PRIORS[league]?.[relation]?.[pairKey(statA, statB)]?.[0] ?? null;
}

/** The pair's own games (Spearman, n) blended with the pooled value, on the latent scale. */
export function blendRho(shared: { r: number; n: number } | null, prior: number | null, k: number): { rho: number; weight: number } {
  const weight = shared ? shared.n / (shared.n + k) : 0;
  const rho = (shared ? weight * latentFromSpearman(shared.r) : 0) + (1 - weight) * (prior ?? 0);
  return { rho: clamp(rho, RHO_LIMIT), weight };
}

export interface PairEstimate {
  /** Latent correlation of the two stats going over. */
  rho: number;
  /** Spearman over the games they shared, and how many. Null with too few. */
  shared: { r: number; n: number } | null;
  /** The pooled value for this kind of pair (latent scale), or null when unknown. */
  prior: number | null;
  /** Share of the estimate that comes from the pair's own games. */
  weight: number;
}

export interface EstimateOptions {
  /** Only games before this time (ms), for backtests. */
  until?: number;
  /** Override SHRINK_GAMES (backtests). */
  shrink?: number;
  /** Override the pooled value (backtests learn it from earlier games). */
  prior?: number | null;
}

/** How two stats move together: the pair's shared games blended with the pooled value. */
export function estimatePair(
  league: ResearchLeague,
  a: { stat: string; logs: GameLogEntry[] },
  b: { stat: string; logs: GameLogEntry[] },
  relation: Relation,
  opts: EstimateOptions = {},
): PairEstimate {
  const { x, y } = sharedValues(league, a, b, relation, opts.until);
  const r = x.length >= MIN_SHARED_GAMES ? spearman(x, y) : null;
  const shared = r == null ? null : { r, n: x.length };
  const prior = opts.prior !== undefined ? opts.prior : pooledPrior(league, relation, a.stat, b.stat);
  const { rho, weight } = blendRho(shared, prior, opts.shrink ?? SHRINK_GAMES[relation]);
  return { rho, shared, prior, weight };
}

/** A leg as the correlation layer sees it. */
export interface CorrLeg {
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  startsAt: string | null;
  stat: string;
  side: Side;
}

const legGame = (l: CorrLeg) => gameKey(l.team, l.opponent, l.startsAt, l.player);

/** How two legs' players relate: one player, teammates, or opponents (null: different games or unknown teams). */
export function relationOf(a: CorrLeg, b: CorrLeg): Relation | null {
  if (a.league !== b.league) return null;
  if (normName(a.player) === normName(b.player)) return "same";
  if (legGame(a) !== legGame(b)) return null;
  if (a.team && b.team) return a.team.toUpperCase() === b.team.toUpperCase() ? "teammates" : "opponents";
  return null;
}

/** The legs that share a game (or a player) with another leg: only these need box scores. */
export function linkedLegs(legs: CorrLeg[]): number[] {
  const out = new Set<number>();
  for (let i = 0; i < legs.length; i++)
    for (let j = i + 1; j < legs.length; j++)
      if (relationOf(legs[i]!, legs[j]!)) {
        out.add(i);
        out.add(j);
      }
  return [...out].sort((a, b) => a - b);
}

/**
 * A pick's correlation is for both stats going over. A Less pick hits when
 * its stat goes under, so one Less pick in the pair flips the sign.
 */
export const sideAdjusted = (rho: number, sideA: Side, sideB: Side) => (sideA === sideB ? rho : -rho);

export interface LegPair {
  a: number;
  b: number;
  relation: Relation;
  /** Correlation of the two picks hitting (Less picks flip the sign); 0 when unknown. */
  rho: number;
  est: PairEstimate | null;
  /** Why there's no estimate, when there isn't one. */
  missing: string | null;
}

/**
 * The legs' correlation matrix (for lib/mvn.ts) and every linked pair, from
 * each leg's game logs (null while loading or when there are none). Legs in
 * different games stay independent.
 */
export function legCorrelations(legs: CorrLeg[], logsOf: (i: number) => GameLogEntry[] | null): { R: number[][]; pairs: LegPair[] } {
  const n = legs.length;
  const R: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  const pairs: LegPair[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const A = legs[i]!;
      const B = legs[j]!;
      const relation = relationOf(A, B);
      if (!relation) continue;
      const rl = researchLeague(A.league);
      let missing: string | null = null;
      let est: PairEstimate | null = null;
      if (!rl) missing = `No box scores for ${A.league}`;
      else if (!supportedStat(rl, A.stat) || !supportedStat(rl, B.stat))
        missing = `${!supportedStat(rl, A.stat) ? A.stat : B.stat} isn't in the box scores`;
      else if (relation === "same" && canonStatKey(A.stat) === canonStatKey(B.stat)) missing = "Same stat twice";
      else {
        const la = logsOf(i);
        const lb = relation === "same" ? la : logsOf(j);
        // Without logs, the pooled value for this kind of pair still applies.
        est = estimatePair(rl, { stat: A.stat, logs: la ?? [] }, { stat: B.stat, logs: lb ?? [] }, relation);
        if (!est.shared && est.prior == null) {
          missing = la && lb ? "Too few shared games, and no pooled value for these stats" : "No game logs found";
          est = null;
        }
      }
      const rho = est ? sideAdjusted(est.rho, A.side, B.side) : 0;
      R[i]![j] = rho;
      R[j]![i] = rho;
      pairs.push({ a: i, b: j, relation, rho, est, missing });
    }
  }
  return { R, pairs };
}

/** Plain words for a correlation, for the UI. */
export function describeRho(rho: number): string {
  const a = Math.abs(rho);
  if (a < 0.05) return "barely related";
  const how = a < 0.15 ? "slightly" : a < 0.3 ? "moderately" : a < 0.5 ? "strongly" : "very strongly";
  return rho > 0 ? `${how} likely to hit together` : `${how} likely to split`;
}
