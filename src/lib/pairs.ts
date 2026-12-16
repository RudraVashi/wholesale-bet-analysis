import { pooledPrior, relationOf, sideAdjusted, type CorrLeg, type Relation } from "@/lib/correlation";
import { bothHit } from "@/lib/mvn";
import { countedOf, normName } from "@/lib/pick";
import { findEntry } from "@/lib/pricing/pickem";
import { canonStatKey, researchLeague, supportedStat } from "@/lib/research";
import type { PayoutEntry, PayoutTable } from "@/lib/types";

/**
 * Same-game pairs: two picks from one game that tend to hit together. Their
 * chance of both hitting beats the product of their chances, which is what a
 * fixed payout table assumes. Opponents make a 2-pick Power on their own;
 * teammates (and one player's two stats) need a pick from another team, so
 * they're priced as a 3-pick Power with the likeliest pick from another game.
 */

export interface PairLeg extends CorrLeg {
  key: string;
  line: number;
  /** Market chance this pick hits. */
  fair: number;
  /** The chance it's judged by: the market's, less price noise (see countedOf). */
  counted?: number;
  gameKey: string;
  /** PrizePicks marks the line odds-adjusted, so it may not pay the standard table. Null when not known. */
  adjusted?: boolean | null;
}

export interface PairIdea<T extends PairLeg> {
  a: T;
  b: T;
  relation: Relation;
  /** Correlation of the two picks hitting. */
  rho: number;
  /** Both hit, with the link and without it. */
  both: number;
  unrelated: number;
  /** The pick from another game that completes a teammates or same-player pair. */
  third: T | null;
  entry: PayoutEntry;
  /** Chance the whole entry hits. */
  pAll: number;
  /** Expected profit per $1 at the standard payout. */
  ev: number;
  /** Smallest all-hit payout worth taking. */
  worthAt: number;
}

const topPays = (e: PayoutEntry) => e.payouts.find((p) => p.hits === e.picks)?.multiplier ?? 0;

/** One pair's numbers, for a given correlation (pooled at first, refined from box scores later). */
export function priceIdea<T extends PairLeg>(
  a: T,
  b: T,
  relation: Relation,
  rho: number,
  third: T | null,
  payouts: PayoutTable,
): PairIdea<T> | null {
  const both = bothHit(countedOf(a), countedOf(b), rho);
  const needsThird = relation !== "opponents";
  if (needsThird && !third) return null;
  const entry = findEntry(payouts, needsThird ? "power-3" : "power-2");
  if (!entry) return null;
  const pAll = needsThird ? both * countedOf(third!) : both;
  return {
    a,
    b,
    relation,
    rho,
    both,
    unrelated: countedOf(a) * countedOf(b),
    third: needsThird ? third : null,
    entry,
    pAll,
    ev: pAll * topPays(entry) - 1,
    worthAt: pAll > 0 ? 1 / pAll : Infinity,
  };
}

/** An odds-adjusted pick is in it (the one from another game counts too), so the app may pay less than the standard table. */
export const usesAdjusted = (i: PairIdea<PairLeg>): boolean => [i.a, i.b, i.third].some((l) => l?.adjusted === true);

/** The same two players, whichever of their lines are paired. */
const whoIn = (i: PairIdea<PairLeg>) => [normName(i.a.player), normName(i.b.player)].sort().join("+");

/** Best value first; with `standardFirst`, after putting pairs with an odds-adjusted pick last: their value isn't what the app pays. */
export const byPairValue =
  (standardFirst: boolean) =>
  (x: PairIdea<PairLeg>, y: PairIdea<PairLeg>): number =>
    (standardFirst ? Number(usesAdjusted(x)) - Number(usesAdjusted(y)) : 0) || y.ev - x.ev;

export interface PairOptions {
  relations?: Relation[];
  /** Only links at least this strong (the point is picks that hit together). */
  minRho?: number;
  limit?: number;
  /** List pairs at the standard payout before any with an odds-adjusted pick. */
  standardFirst?: boolean;
}

/**
 * The best same-game pairs among priced lines (pooled correlations only: no
 * box scores needed), best value first, one per pair of players.
 */
export function findPairs<T extends PairLeg>(cands: T[], payouts: PayoutTable, opts: PairOptions = {}): PairIdea<T>[] {
  const limit = opts.limit ?? 40;
  if (!opts.standardFirst) return pairsAmong(cands, payouts, opts).slice(0, limit);
  // Found on their own, so an odds-adjusted line never takes the place of a standard one in a pair that could do without it.
  const standard = pairsAmong(
    cands.filter((c) => c.adjusted !== true),
    payouts,
    opts,
  );
  const found = new Set(standard.map(whoIn));
  const rest = pairsAmong(cands, payouts, opts).filter((i) => !found.has(whoIn(i)));
  return [...standard, ...rest].slice(0, limit);
}

function pairsAmong<T extends PairLeg>(cands: T[], payouts: PayoutTable, opts: PairOptions): PairIdea<T>[] {
  const relations = opts.relations ?? ["opponents", "teammates"];
  const minRho = opts.minRho ?? 0.03;
  const usable = cands.filter((c) => {
    const rl = researchLeague(c.league);
    return rl != null && supportedStat(rl, c.stat);
  });
  // The likeliest picks first, for completing pairs that need another team.
  const byFair = [...cands].sort((x, y) => countedOf(y) - countedOf(x));
  const thirdFor = (a: T, b: T) =>
    byFair.find(
      (c) =>
        c.gameKey !== a.gameKey &&
        normName(c.player) !== normName(a.player) &&
        normName(c.player) !== normName(b.player) &&
        !(c.team && a.team && c.team.toUpperCase() === a.team.toUpperCase()),
    ) ?? null;
  const byGame = new Map<string, T[]>();
  for (const c of usable) byGame.set(c.gameKey, [...(byGame.get(c.gameKey) ?? []), c]);

  const best = new Map<string, PairIdea<T>>();
  for (const group of byGame.values()) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i]!;
        const b = group[j]!;
        const relation = relationOf(a, b);
        if (!relation || !relations.includes(relation)) continue;
        if (relation === "same" && canonStatKey(a.stat) === canonStatKey(b.stat)) continue;
        const prior = pooledPrior(researchLeague(a.league)!, relation, a.stat, b.stat);
        if (prior == null) continue;
        const rho = sideAdjusted(prior, a.side, b.side);
        if (rho < minRho) continue;
        const idea = priceIdea(a, b, relation, rho, relation === "opponents" ? null : thirdFor(a, b), payouts);
        if (!idea) continue;
        const who = whoIn(idea);
        const prev = best.get(who);
        if (!prev || idea.ev > prev.ev) best.set(who, idea);
      }
    }
  }
  return [...best.values()].sort(byPairValue(false));
}
