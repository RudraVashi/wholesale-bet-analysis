import { evaluateEntry, findEntry } from "@/lib/pricing/pickem";
import { comboResult, gradeLeg, type GameLeague, type GameMarket, type GameResult, type LegOutcome, type LegPick } from "@/lib/gamelines";
import type { PayoutTable, Side } from "@/lib/types";

/**
 * Bet ledger math. Expected value is locked at placement; closing-line value
 * (CLV) compares the price you took with the fair price at close — over a
 * season, CLV is the most reliable sign that an edge is real.
 */

export type BetResult = "open" | "won" | "lost" | "push" | "void";
export type LegResult = "open" | "hit" | "miss" | "push" | "void";

export interface LedgerLeg {
  label: string;
  fair: number;
  closingFair?: number | null;
  result: LegResult;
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
  legs?: LedgerLeg[];
  /** Game-line combos: one per entry in legs, same order. */
  gameLegs?: GameLegRef[];
  /** Expected return per unit staked at placement (pick'em). */
  expectedReturn?: number;
  result: BetResult;
  /** Total returned, stake included. Overrides the computed payout when set. */
  payoutOverride?: number | null;
  notes?: string;
}

export function expectedProfit(bet: LedgerBet): number | null {
  if (bet.kind === "straight") {
    if (bet.decimal == null || bet.fairAtPlacement == null) return null;
    return bet.stake * (bet.fairAtPlacement * bet.decimal - 1);
  }
  if (bet.expectedReturn == null) return null;
  return bet.stake * (bet.expectedReturn - 1);
}

/** Pick'em result from leg results. Pushed or voided legs shrink the entry, as PrizePicks does. */
export function pickemOutcome(
  bet: LedgerBet,
  payouts: PayoutTable,
): { result: BetResult; multiplier: number | null } {
  const legs = bet.legs ?? [];
  if (legs.some((l) => l.result === "open") || !bet.entryKey) {
    return { result: "open", multiplier: null };
  }
  const live = legs.filter((l) => l.result === "hit" || l.result === "miss");
  const hits = live.filter((l) => l.result === "hit").length;
  const [type] = bet.entryKey.split("-");
  if (live.length < 2) return { result: "push", multiplier: 1 };
  const entry = findEntry(payouts, `${type}-${live.length}`);
  if (!entry) return { result: "push", multiplier: 1 };
  const m = entry.payouts.find((p) => p.hits === hits)?.multiplier ?? 0;
  return { result: m > 1 ? "won" : m === 1 ? "push" : "lost", multiplier: m };
}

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
