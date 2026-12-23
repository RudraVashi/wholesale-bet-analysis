import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LegResult } from "@/lib/ledger";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import { scoreLine, scoreTitle, slipScore } from "@/lib/slip-score";

const score = (entryKey: string | undefined, ...results: LegResult[]) => slipScore(results, { entryKey }, FALLBACK_PAYOUTS);
const says = (entryKey: string | undefined, ...results: LegResult[]) => {
  const s = score(entryKey, ...results);
  return [scoreTitle(s), scoreLine(s, entryKey?.startsWith("power") ?? true)];
};

describe("how a slip is doing", () => {
  it("counts what's in, and what it pays with everything left hitting", () => {
    assert.deepEqual(score("power-3", "hit", "open", "void"), { hits: 1, misses: 0, out: 1, open: 1, pays: 3 });
    assert.deepEqual(score("power-3", "hit", "open", "miss"), { hits: 1, misses: 1, out: 0, open: 1, pays: 0 });
    assert.equal(slipScore(["hit", "open"], { entryKey: "power-2", allHitPays: 2.4 }, FALLBACK_PAYOUTS).pays, 2.4, "what the app showed");
  });

  it("says what it pays before anything is in", () => {
    assert.deepEqual(says("power-2", "open", "open"), ["Nothing finished yet", "It pays 3× if they all hit. Each is scored once its game is over."]);
    // Without an entry to go by it only keeps score.
    assert.deepEqual(says(undefined, "open", "open"), ["Nothing finished yet", "Each pick is scored once its game is over."]);
  });

  it("says whether it's still alive", () => {
    assert.deepEqual(says("power-3", "hit", "hit", "open"), ["2 hit, 0 missed so far", "Still alive: it pays 6× if the last one hits."]);
    assert.deepEqual(says("power-3", "hit", "open", "open"), ["1 hit, 0 missed so far", "Still alive: it pays 6× if the rest hit."]);
    assert.deepEqual(says("power-3", "hit", "miss", "open"), ["1 hit, 1 missed so far", "It has already lost: one miss ends a Power Play."]);
    assert.equal(says("flex-3", "miss", "miss", "open")[1], "It has already lost: that's too many misses for a Flex Play.");
    assert.equal(says("flex-3", "hit", "miss", "open")[1], "Still alive: it pays 1× if the last one hits.");
  });

  it("says how it ended", () => {
    assert.deepEqual(says("power-2", "hit", "hit"), ["2 of 2 hit", "It pays 3× your money."]);
    assert.deepEqual(says("power-2", "hit", "miss"), ["1 of 2 hit", "It pays nothing."]);
    assert.deepEqual(says("flex-3", "hit", "hit", "miss"), ["2 of 3 hit", "You get your money back."]);
  });

  it("explains a pick that didn't count", () => {
    assert.deepEqual(says("power-3", "hit", "hit", "void"), ["2 of 2 hit", "It pays 3× your money. One doesn't count, so it pays as a smaller entry."]);
    assert.match(says("flex-5", "hit", "hit", "hit", "void", "push")[1]!, / Two don't count, so it pays as a smaller entry\.$/);
    assert.equal(says("power-3", "hit", "void", "open")[1], "Still alive: it pays 3× if the last one hits. One doesn't count, so it pays as a smaller entry.");
    assert.equal(says("power-2", "void", "void")[0], "None of these counted");
  });
});
