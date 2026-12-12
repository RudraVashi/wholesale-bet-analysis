import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { GameResult } from "@/lib/gamelines";
import { clv, equityCurve, expectedProfit, gradeGameBet, pickemOutcome, PUSH_NOTE, realizedProfit, summarize, type LedgerBet } from "@/lib/ledger";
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

describe("game-line combos", () => {
  const combo = (over: Partial<LedgerBet> = {}): LedgerBet =>
    straight({
      venue: "game-lines",
      label: "2-leg combo",
      result: "open",
      closingFair: null,
      decimal: 3.6,
      fairAtPlacement: 0.27,
      legs: [
        { label: "Boston to win", fair: 0.6, result: "open" },
        { label: "Over 177.5 (SAS @ BOS)", fair: 0.45, result: "open" },
      ],
      gameLegs: [
        { gameId: "NBA|2026-12-11|SAS|BOS", league: "NBA", market: "moneyline", pick: "home", line: null, startsAt: "2026-12-12T00:30:00Z" },
        { gameId: "NBA|2026-12-11|SAS|BOS", league: "NBA", market: "total", pick: "over", line: 177.5, startsAt: "2026-12-12T00:30:00Z" },
      ],
      ...over,
    });
  const final: GameResult = { id: "NBA|2026-12-11|SAS|BOS", final: true, awayScore: 84, homeScore: 94, winner: "home" };
  const results = new Map([[final.id, final]]);

  it("grades every leg from the final score and settles the bet", () => {
    const patch = gradeGameBet(combo(), results)!;
    assert.deepEqual(patch.legs!.map((l) => l.result), ["hit", "hit"]);
    assert.equal(patch.result, "won");
    close(realizedProfit({ ...combo(), ...patch }, FALLBACK_PAYOUTS)!, 10 * 2.6);
  });

  it("waits for unfinished games, keeps hand grades, and flags pushes", () => {
    assert.equal(gradeGameBet(combo(), new Map()), null);
    const manual = combo({ legs: [{ label: "Boston to win", fair: 0.6, result: "miss" }, { label: "Over", fair: 0.45, result: "open" }] });
    assert.equal(gradeGameBet(manual, results)!.result, "lost");
    const pushLine = combo();
    pushLine.gameLegs![1] = { ...pushLine.gameLegs![1]!, line: 178 };
    const patch = gradeGameBet(pushLine, results)!;
    assert.equal(patch.result, "won");
    assert.ok(patch.notes?.includes(PUSH_NOTE));
    assert.equal(gradeGameBet(combo({ result: "lost" }), results), null);
  });
});
