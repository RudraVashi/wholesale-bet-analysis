import { realizedProfit, settledResult, type BetResult, type LedgerBet } from "@/lib/ledger";
import type { PickRecord, PickResult } from "@/lib/pick";
import type { PayoutTable } from "@/lib/types";

/**
 * "Since your last visit": what settled while you were away. The desk notes
 * which bets and picks were still open when you last looked, and reports the
 * ones that have finished since.
 */

export interface VisitSnapshot {
  at: string;
  openBets: string[];
  openPicks: string[];
}

export interface Recap {
  since: string;
  picks: (Pick<PickRecord, "id" | "player" | "side" | "line" | "stat"> & { label: string; result: Exclude<PickResult, "open">; actual: number | null })[];
  bets: { id: string; label: string; result: BetResult; profit: number }[];
  profit: number;
  slip: { graded: number; hits: number; misses: number };
}

const sideWord = (s: string) => (s === "over" ? "More" : "Less");
const after = (iso: string | null | undefined, since: number) => {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) && t > since;
};

export function snapshotOf(bets: LedgerBet[], picks: PickRecord[], payouts: PayoutTable, now: number): VisitSnapshot {
  return {
    at: new Date(now).toISOString(),
    openBets: bets.filter((b) => realizedProfit(b, payouts) == null).map((b) => b.id),
    openPicks: picks.filter((p) => p.result === "open").map((p) => p.id),
  };
}

export function recapSince(
  snap: VisitSnapshot | null,
  bets: LedgerBet[],
  picks: PickRecord[],
  payouts: PayoutTable,
  slipGrades: { result: string; at: string }[],
): Recap | null {
  if (!snap) return null;
  const since = Date.parse(snap.at);
  if (!Number.isFinite(since)) return null;
  const wasOpenBet = new Set(snap.openBets);
  const wasOpenPick = new Set(snap.openPicks);

  const pickOut: Recap["picks"] = [];
  for (const p of picks) {
    if (p.result === "open") continue;
    if (!wasOpenPick.has(p.id) && !after(p.lockedAt, since)) continue;
    const { id, player, side, line, stat } = p;
    pickOut.push({ id, player, side, line, stat, label: `${player} ${sideWord(side)} ${line} ${stat}`, result: p.result, actual: p.actual ?? null });
  }

  const betOut: Recap["bets"] = [];
  for (const b of bets) {
    if (!wasOpenBet.has(b.id) && !after(b.placedAt, since)) continue;
    const profit = realizedProfit(b, payouts);
    if (profit == null) continue;
    betOut.push({ id: b.id, label: b.label, result: settledResult(b, payouts), profit });
  }

  const fresh = slipGrades.filter((g) => after(g.at, since));
  const slip = {
    graded: fresh.length,
    hits: fresh.filter((g) => g.result === "hit").length,
    misses: fresh.filter((g) => g.result === "miss").length,
  };

  if (!pickOut.length && !betOut.length && !slip.graded) return null;
  return { since: snap.at, picks: pickOut, bets: betOut, profit: betOut.reduce((s, b) => s + b.profit, 0), slip };
}
