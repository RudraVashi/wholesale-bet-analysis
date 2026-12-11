import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clv, equityCurve, expectedProfit, pickemOutcome, realizedProfit, summarize, type LedgerBet } from "@/lib/ledger";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";

const close = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

const straight = (over: Partial<LedgerBet> = {}): LedgerBet => ({
  id: "b1",
  placedAt: "2026-12-10T20:00:00.000Z",
  kind: "straight",
  venue: "fanduel",
  label: "Test o6.5",
  stake: 10,
  decimal: 2.2,
  fairAtPlacement: 0.5,
  closingFair: 0.52,
  result: "won",
  ...over,
});

describe("straight bets", () => {
  it("expected and realized profit", () => {
    close(expectedProfit(straight())!, 10 * (0.5 * 2.2 - 1));
    close(realizedProfit(straight(), FALLBACK_PAYOUTS)!, 12);
    close(realizedProfit(straight({ result: "lost" }), FALLBACK_PAYOUTS)!, -10);
    assert.equal(realizedProfit(straight({ result: "open" }), FALLBACK_PAYOUTS), null);
  });
  it("CLV is EV of the taken price at the closing fair", () => {
    const c = clv(straight())!;
    assert.equal(c.unit, "ev");
    close(c.value, 0.52 * 2.2 - 1);
  });
  it("a payout override wins over the computed payout", () => {
    close(realizedProfit(straight({ payoutOverride: 21.5 }), FALLBACK_PAYOUTS)!, 11.5);
  });
});

describe("pick'em entries", () => {
  const entry = (results: ("hit" | "miss" | "push" | "void" | "open")[]): LedgerBet => ({
    id: "e1",
    placedAt: "2026-12-10T21:00:00.000Z",
    kind: "pickem",
    venue: "prizepicks",
    label: "entry",
    stake: 5,
    entryKey: "flex-5",
    expectedReturn: 1.08,
    legs: results.map((r, i) => ({ label: `leg ${i}`, fair: 0.57, closingFair: 0.59, result: r })),
    result: "open",
  });

  it("pays by hits on the official table", () => {
    assert.deepEqual(pickemOutcome(entry(["hit", "hit", "hit", "hit", "miss"]), FALLBACK_PAYOUTS), { result: "won", multiplier: 2 });
    close(realizedProfit(entry(["hit", "hit", "hit", "miss", "miss"]), FALLBACK_PAYOUTS)!, 5 * (0.4 - 1));
    assert.equal(realizedProfit(entry(["hit", "open", "hit", "hit", "hit"]), FALLBACK_PAYOUTS), null);
  });

  it("a void shrinks the entry to the next size down", () => {
    // 5-pick flex with one void plays as a 4-pick flex: 4/4 pays 6x.
    assert.deepEqual(pickemOutcome(entry(["hit", "hit", "hit", "hit", "void"]), FALLBACK_PAYOUTS), { result: "won", multiplier: 6 });
  });

  it("summary separates skill from luck", () => {
    const bets = [straight(), straight({ id: "b2", result: "lost", placedAt: "2026-12-10T22:00:00.000Z" }), entry(["hit", "hit", "hit", "hit", "hit"])];
    const s = summarize(bets, FALLBACK_PAYOUTS);
    assert.equal(s.settled, 3);
    close(s.profit, 12 - 10 + 5 * 9);
    close(s.expected, 2 * 10 * 0.1 + 5 * 0.08);
    close(s.luck, s.profit - s.expected);
    assert.equal(equityCurve(bets, FALLBACK_PAYOUTS).length, 3);
    close(clv(entry(["open", "open", "open", "open", "open"]))!.value, 0.02);
  });
});
