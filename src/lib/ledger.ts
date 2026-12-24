import { entryWith, evaluateEntry, findEntry } from "@/lib/pricing/pickem";
import { normName } from "@/lib/names";
import { canGrade } from "@/lib/grade";
import { comboResult, gradeLeg, type GameLeague, type GameMarket, type GameResult, type LegOutcome, type LegPick } from "@/lib/gamelines";
import type { PayoutTable, Side } from "@/lib/types";

/**
 * Bet ledger math. Expected value is locked at placement; closing-line value
 * (CLV) compares the price you took with the fair price at close — over a
 * season, CLV is the most reliable sign that an edge is real.
 */

export type BetResult = "open" | "won" | "lost" | "push" | "void";
export type LegResult = "open" | "hit" | "miss" | "push" | "void";

/** What a PrizePicks leg was, so the desk can grade it from the box score. */
export interface PropRef {
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  stat: string;
  line: number;
  side: Side;
  startsAt: string | null;
}

export interface LedgerLeg {
  label: string;
  fair: number;
  closingFair?: number | null;
  result: LegResult;
  /** At another app: what the entry pays when this one doesn't count and the rest hit. PrizePicks' is in its payout table. */
  without?: number;
  /** PrizePicks legs logged from the slip: graded automatically once the game is over. */
  prop?: PropRef;
  /** The player's number, once graded. */
  actual?: number | null;
}

/** A game-line leg saved from the combo checker, so the desk can grade it from the final score. */
export interface GameLegRef {
  gameId: string;
  league: GameLeague;
  market: GameMarket;
  pick: LegPick;
  line: number | null;
  startsAt: string | null;
}

export interface LedgerBet {
  id: string;
  placedAt: string;
  kind: "straight" | "pickem";
  venue: string;
  label: string;
  stake: number;
  side?: Side;
  line?: number;
  /** All-in decimal odds taken, after any exchange fee. */
  decimal?: number;
  fairAtPlacement?: number;
  closingFair?: number | null;
  entryKey?: string;
  /** Power plays with odds-adjusted picks: what the app paid for every pick hitting, when it isn't the standard payout. */
  allHitPays?: number;
  legs?: LedgerLeg[];
  /** Game-line combos: one per entry in legs, same order. */
  gameLegs?: GameLegRef[];
  /** Expected return per unit staked at placement (pick'em). */
  expectedReturn?: number;
  result: BetResult;
  /** Total returned, stake included. Overrides the computed payout when set. */
  payoutOverride?: number | null;
  notes?: string;
  /** The slip legs' ids, on entries saved from the slip. */
  fromSlip?: string[];
}

export function expectedProfit(bet: LedgerBet): number | null {
  if (bet.kind === "straight") {
    if (bet.decimal == null || bet.fairAtPlacement == null) return null;
    return bet.stake * (bet.fairAtPlacement * bet.decimal - 1);
  }
  if (bet.expectedReturn == null) return null;
  return bet.stake * (bet.expectedReturn - 1);
}

export interface EntryPayout {
  result: BetResult;
  /** Total returned per $1 staked; null while a leg is open. */
  multiplier: number | null;
  hits: number;
  /** Legs that count: pushed or voided legs drop out, shrinking the entry. */
  counted: number;
}

/**
 * What a PrizePicks entry pays from its leg results. A pushed or voided leg
 * drops out and the entry pays as the smaller one (a 6-pick Flex with a void
 * pays as a 5-pick Flex, see entryWith); under two legs left, the entry is refunded.
 */
export function entryPayout(results: LegResult[], entryKey: string, payouts: PayoutTable): EntryPayout {
  const hits = results.filter((r) => r === "hit").length;
  const counted = results.filter((r) => r === "hit" || r === "miss").length;
  if (results.some((r) => r === "open")) return { result: "open", multiplier: null, hits, counted };
  const paysAs = entryWith(entryKey, counted);
  const entry = paysAs ? findEntry(payouts, paysAs) : undefined;
  if (!entry) return { result: "push", multiplier: 1, hits, counted };
  const m = entry.payouts.find((p) => p.hits === hits)?.multiplier ?? 0;
  return { result: m > 1 ? "won" : m === 1 ? "push" : "lost", multiplier: m, hits, counted };
}

/** Pick'em result from leg results. Pushed or voided legs shrink the entry, as PrizePicks does. */
export function pickemOutcome(
  bet: Pick<LedgerBet, "entryKey" | "allHitPays"> & { legs?: Pick<LedgerLeg, "result" | "without">[] },
  payouts: PayoutTable,
): { result: BetResult; multiplier: number | null } {
  if (!bet.entryKey) return { result: "open", multiplier: null };
  const legs = bet.legs ?? [];
  const { result, multiplier, hits } = entryPayout(legs.map((l) => l.result), bet.entryKey, payouts);
  // Only for the full entry: with a pick taken out the app works out a new payout, and the standard one is the best guess.
  if (bet.allHitPays != null && result !== "open" && hits === legs.length) return { result: "won", multiplier: bet.allHitPays };
  const out = legs.filter((l) => l.result === "void" || l.result === "push");
  if (result === "won" && out.length === 1 && out[0]!.without) return { result, multiplier: out[0]!.without };
  return { result, multiplier };
}

/** Open PrizePicks legs of a bet that can be graded from a box score. */
export function gradableLegs(bet: LedgerBet): { index: number; prop: PropRef }[] {
  if (bet.kind !== "pickem") return [];
  return (bet.legs ?? []).flatMap((l, index) => (l.prop && l.result === "open" ? [{ index, prop: l.prop }] : []));
}

/** Whether a leg's result has to come from you: its league isn't one the desk can look up. A game-line leg is graded from the final score. */
export function needsMarking(bet: LedgerBet, index: number): boolean {
  const leg = bet.legs?.[index];
  return leg != null && leg.result === "open" && !bet.gameLegs?.[index] && !(leg.prop && canGrade(leg.prop.league));
}

/** Leg results from grading, folded into a bet: null when nothing changed. */
export function applyLegGrades(
  bet: LedgerBet,
  grades: Map<string, { result: LegResult | null; actual: number | null }>,
): Partial<LedgerBet> | null {
  let changed = false;
  const legs = (bet.legs ?? []).map((l, i) => {
    const g = grades.get(legGradeId(bet.id, i));
    if (!g || g.result == null || l.result !== "open") return l;
    changed = true;
    return { ...l, result: g.result, actual: g.actual };
  });
  return changed ? { legs } : null;
}

export const legGradeId = (betId: string, index: number) => `${betId}#${index}`;

export function settledResult(bet: LedgerBet, payouts: PayoutTable): BetResult {
  return bet.kind === "pickem" ? pickemOutcome(bet, payouts).result : bet.result;
}

/** Net profit of a settled bet; null while open. */
export function realizedProfit(bet: LedgerBet, payouts: PayoutTable): number | null {
  if (bet.payoutOverride != null && settledResult(bet, payouts) !== "open") {
    return bet.payoutOverride - bet.stake;
  }
  if (bet.kind === "pickem") {
    const { result, multiplier } = pickemOutcome(bet, payouts);
    if (result === "open" || multiplier == null) return null;
    return bet.stake * (multiplier - 1);
  }
  switch (bet.result) {
    case "won":
      return bet.decimal != null ? bet.stake * (bet.decimal - 1) : null;
    case "lost":
      return -bet.stake;
    case "push":
    case "void":
      return 0;
    default:
      return null;
  }
}

/**
 * CLV. Straight bets: EV of your price at the closing fair probability.
 * Pick'em: mean change in fair probability per leg, in probability points.
 */
export function clv(bet: LedgerBet): { value: number; unit: "ev" | "pts" } | null {
  if (bet.kind === "straight") {
    if (bet.closingFair == null || bet.decimal == null) return null;
    return { value: bet.closingFair * bet.decimal - 1, unit: "ev" };
  }
  const legs = (bet.legs ?? []).filter((l) => l.closingFair != null);
  if (legs.length === 0) return null;
  const mean = legs.reduce((s, l) => s + (l.closingFair! - l.fair), 0) / legs.length;
  return { value: mean, unit: "pts" };
}

const pickOf = (p: PropRef) => [p.league.toUpperCase(), normName(p.player), normName(p.stat), p.line, p.side, p.startsAt?.slice(0, 10) ?? "?"].join("|");

const setOf = (picks: (PropRef | undefined)[]) => picks.map((p) => (p ? pickOf(p) : "?")).sort().join("\n");

/** Whether two entries are the same picks, all of them and no others. */
export const samePicks = (a: PropRef[], b: PropRef[]): boolean => setOf(a) === setOf(b);

/** The saved entry of these picks. Sharing a pick with one doesn't make it the same entry. */
export function savedBet(bets: LedgerBet[], picks: PropRef[]): LedgerBet | null {
  const mine = setOf(picks);
  return (picks.length > 0 && bets.find((b) => b.fromSlip != null && setOf((b.legs ?? []).map((l) => l.prop)) === mine)) || null;
}

/** A pick in a saved entry, and all of them in the entry's own name. `press`: what the app's button says. */
export const legLabel = (l: PropRef, press = l.side === "over" ? "More" : "Less") => `${l.player} ${l.stat} ${press} ${l.line}`;
export const legsLabel = (legs: PropRef[]) => legs.map((l) => `${l.player.split(" ").slice(-1)[0]} ${l.side === "over" ? "o" : "u"}${l.line}`).join(", ");

/** Money on bets still open that share a game with these picks: they win and lose together, so they count as one bet. */
export function ridingOn(bets: LedgerBet[], games: ReadonlySet<string>, payouts: PayoutTable, gameOf: (p: PropRef) => string): number {
  return bets
    .filter((b) => settledResult(b, payouts) === "open" && (b.legs ?? []).some((l) => l.prop && l.result === "open" && games.has(gameOf(l.prop))))
    .reduce((s, b) => s + b.stake, 0);
}

export interface LedgerSummary {
  bets: number;
  settled: number;
  open: number;
  openStake: number;
  staked: number;
  profit: number;
  roi: number | null;
  expected: number;
  /** Profit minus expected profit on settled bets: variance, not skill. */
  luck: number;
  meanEv: number | null;
  meanClvEv: number | null;
  meanClvPts: number | null;
  beatCloseRate: number | null;
}

export function summarize(bets: LedgerBet[], payouts: PayoutTable): LedgerSummary {
  let settled = 0;
  let openCount = 0;
  let openStake = 0;
  let staked = 0;
  let profit = 0;
  let expected = 0;
  let evStake = 0;
  let evWeighted = 0;
  const clvEv: number[] = [];
  const clvPts: number[] = [];
  for (const b of bets) {
    const p = realizedProfit(b, payouts);
    const e = expectedProfit(b);
    if (e != null && b.stake > 0) {
      evWeighted += e;
      evStake += b.stake;
    }
    const c = clv(b);
    if (c) (c.unit === "ev" ? clvEv : clvPts).push(c.value);
    if (p == null) {
      openCount += 1;
      openStake += b.stake;
      continue;
    }
    settled += 1;
    staked += b.stake;
    profit += p;
    expected += e ?? 0;
  }
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const allClv = [...clvEv, ...clvPts];
  return {
    bets: bets.length,
    settled,
    open: openCount,
    openStake,
    staked,
    profit,
    roi: staked > 0 ? profit / staked : null,
    expected,
    luck: profit - expected,
    meanEv: evStake > 0 ? evWeighted / evStake : null,
    meanClvEv: mean(clvEv),
    meanClvPts: mean(clvPts),
    beatCloseRate: allClv.length ? allClv.filter((x) => x > 0).length / allClv.length : null,
  };
}

/** Running actual vs expected profit over settled bets, oldest first. */
export function equityCurve(
  bets: LedgerBet[],
  payouts: PayoutTable,
): { index: number; date: string; label: string; actual: number; expected: number }[] {
  const settled = bets
    .map((b) => ({ b, p: realizedProfit(b, payouts) }))
    .filter((x): x is { b: LedgerBet; p: number } => x.p != null)
    .sort((a, z) => a.b.placedAt.localeCompare(z.b.placedAt));
  let actual = 0;
  let exp = 0;
  return settled.map(({ b, p }, i) => {
    actual += p;
    exp += expectedProfit(b) ?? 0;
    return { index: i + 1, date: b.placedAt, label: b.label, actual, expected: exp };
  });
}

/** Expected return per unit of a pick'em entry from its legs' fair probabilities. */
export function entryExpectedReturn(probs: number[], entryKey: string, payouts: PayoutTable): number | null {
  const entry = findEntry(payouts, entryKey);
  if (!entry || entry.picks !== probs.length) return null;
  return evaluateEntry(probs, entry).expectedReturn;
}

/** Note added when a combo wins with a pushed leg: the app pays less than the saved price. */
export const PUSH_NOTE = "A leg pushed, so the app paid less than the full combo: enter what it returned.";

/**
 * Applies final scores to a saved game-line combo. Legs already graded (by
 * hand or earlier) are kept. Null when nothing changes.
 */
export function gradeGameBet(bet: LedgerBet, results: Map<string, GameResult>): Partial<LedgerBet> | null {
  const refs = bet.gameLegs;
  if (!refs?.length || !bet.legs || bet.legs.length !== refs.length || bet.result !== "open") return null;
  const legs = bet.legs.map((l, i) => (l.result !== "open" ? l : { ...l, result: gradeLeg(refs[i]!, results.get(refs[i]!.gameId)) as LegResult }));
  const outcomes: LegOutcome[] = legs.map((l) => (l.result === "void" ? "push" : l.result));
  const { result, pushed } = comboResult(outcomes);
  const changed = legs.some((l, i) => l.result !== bet.legs![i]!.result) || result !== bet.result;
  if (!changed) return null;
  const patch: Partial<LedgerBet> = { legs, result };
  if (result === "won" && pushed > 0 && bet.payoutOverride == null && !(bet.notes ?? "").includes(PUSH_NOTE)) {
    patch.notes = [bet.notes, PUSH_NOTE].filter(Boolean).join(" ");
  }
  return patch;
}
