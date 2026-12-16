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

export interface PairOptions {
  relations?: Relation[];
  /** Only links at least this strong (the point is picks that hit together). */
  minRho?: number;
  limit?: number;
}

/**
 * The best same-game pairs among priced lines (pooled correlations only: no
 * box scores needed), best value first, one per pair of players.
 */
export function findPairs<T extends PairLeg>(cands: T[], payouts: PayoutTable, opts: PairOptions = {}): PairIdea<T>[] {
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
        const who = [normName(a.player), normName(b.player)].sort().join("+");
        const prev = best.get(who);
        if (!prev || idea.ev > prev.ev) best.set(who, idea);
      }
    }
  }
  return [...best.values()].sort((x, y) => y.ev - x.ev).slice(0, opts.limit ?? 40);
}
