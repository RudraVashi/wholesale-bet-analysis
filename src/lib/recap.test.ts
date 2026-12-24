import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LedgerBet } from "@/lib/ledger";
import type { PickRecord } from "@/lib/pick";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import { recapSince, snapshotOf } from "@/lib/recap";

const T0 = Date.parse("2026-12-13T12:00:00Z");
const bet = (id: string, result: LedgerBet["result"], placedAt = "2026-12-13T10:00:00Z"): LedgerBet => ({
  id,
  placedAt,
  kind: "straight",
  venue: "fanduel",
  label: `bet ${id}`,
  stake: 10,
  decimal: 2,
  result,
});
const pick = (id: string, result: PickRecord["result"], lockedAt = "2026-12-13T10:00:00Z") =>
  ({ id, result, lockedAt, player: "Brock Purdy", side: "over", line: 15.5, stat: "Rush Yards", actual: result === "open" ? null : 28 }) as PickRecord;

describe("since your last visit", () => {
  const before = { bets: [bet("a", "open"), bet("b", "won")], picks: [pick("p1", "open"), pick("p0", "hit")] };
  const snap = snapshotOf(before.bets, before.picks, FALLBACK_PAYOUTS, T0);

  it("remembers what was open", () => {
    assert.deepEqual(snap.openBets, ["a"]);
    assert.deepEqual(snap.openPicks, ["p1"]);
  });

  it("reports only what settled since then", () => {
    const bets = [bet("a", "won"), bet("b", "won"), bet("c", "lost", "2026-12-13T15:00:00Z"), bet("d", "open", "2026-12-13T16:00:00Z")];
    const picks = [pick("p1", "hit"), pick("p0", "hit")];
    const r = recapSince(snap, bets, picks, FALLBACK_PAYOUTS, [
      { result: "hit", at: "2026-12-13T20:00:00Z" },
      { result: "miss", at: "2026-12-13T21:00:00Z" },
      { result: "hit", at: "2026-12-13T08:00:00Z" },
    ])!;
    assert.deepEqual(r.bets.map((b) => b.id), ["a", "c"], "b was already settled; d is still open");
    assert.equal(r.profit, 0, "+10 and −10");
    assert.deepEqual(r.picks.map((p) => p.label), ["Brock Purdy More 15.5 Rush Yards"]);
    // The Simple view says it in its own words.
    assert.deepEqual(r.picks.map(({ player, side, line, stat }) => [player, side, line, stat]), [["Brock Purdy", "over", 15.5, "Rush Yards"]]);
    assert.deepEqual(r.slip, { graded: 2, hits: 1, misses: 1 });
  });

  it("says nothing when nothing changed or there was no earlier visit", () => {
    assert.equal(recapSince(snap, before.bets, before.picks, FALLBACK_PAYOUTS, []), null);
    assert.equal(recapSince(null, before.bets, before.picks, FALLBACK_PAYOUTS, []), null);
  });
});
