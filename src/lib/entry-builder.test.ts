import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bestEntries, buildEntry, rankLegs } from "@/lib/entry-builder";
import { evaluateEntry, FALLBACK_PAYOUTS, findEntry } from "@/lib/pricing/pickem";

const FLEX6 = findEntry(FALLBACK_PAYOUTS, "flex-6")!;
const OPTS = { minEdge: 0.01, oneGamePerLeg: true };
const leg = (player: string, fair: number, gameKey: string) => ({ key: `${player}|over`, player, gameKey, fair });

describe("entry builder", () => {
  const lines = [
    leg("A", 0.6, "G1"),
    leg("B", 0.57, "G1"), // same game as A
    leg("B.", 0.565, "G9"), // B again, written differently: one pick per player
    leg("C", 0.58, "G2"),
    leg("D", 0.55, "G3"),
    leg("E", 0.54, "G4"),
    leg("F", 0.53, "G5"),
    leg("G", 0.52, "G6"),
  ];

  it("takes the most likely lines, one per player and game", () => {
    assert.deepEqual(
      rankLegs(lines, OPTS).map((l) => l.player),
      ["A", "C", "B.", "D", "E", "F", "G"],
    );
    // Allowing same-game legs lets B in, and then its other spelling is a repeat.
    assert.deepEqual(
      rankLegs(lines, { ...OPTS, oneGamePerLeg: false }, 4).map((l) => l.player),
      ["A", "C", "B", "D"],
    );
  });

  it("builds the 6-pick Flex and counts how many legs clear its break-even", () => {
    const built = buildEntry(lines, FLEX6, OPTS);
    assert.deepEqual(
      built.legs.map((l) => l.c.player),
      ["A", "C", "B.", "D", "E", "F"],
    );
    assert.equal(built.clearing, 3); // 60%, 58% and 56.5% clear 54.2% + 1 pt
    const expected = evaluateEntry([0.6, 0.58, 0.565, 0.55, 0.54, 0.53], FLEX6);
    assert.ok(Math.abs(built.result!.ev - expected.ev) < 1e-12);
  });

  it("ranks, checks and prices legs by their counted chance when they have one", () => {
    // B's market chance is higher, but one book prices it: counted, it falls below C.
    const pool = [
      { ...leg("A", 0.6, "G1"), counted: 0.595 },
      { ...leg("B", 0.59, "G2"), counted: 0.571 },
      { ...leg("C", 0.585, "G3"), counted: 0.58 },
    ];
    assert.deepEqual(rankLegs(pool, OPTS).map((l) => l.player), ["A", "C", "B"]);
    const power3 = findEntry(FALLBACK_PAYOUTS, "power-3")!;
    const built = buildEntry(pool, power3, { ...OPTS, minEdge: 0 });
    const expected = evaluateEntry([0.595, 0.58, 0.571], power3);
    assert.ok(Math.abs(built.result!.ev - expected.ev) < 1e-12);
    assert.equal(built.clearing, built.legs.filter((l) => (l.c.counted ?? l.c.fair) >= power3.breakEven).length);
  });

  it("can't fill an entry with too few lines, and ranks the ones it can by EV", () => {
    assert.equal(buildEntry(lines.slice(0, 3), FLEX6, OPTS).result, null);
    const ranked = bestEntries(lines, FALLBACK_PAYOUTS, OPTS);
    assert.ok(ranked.length > 0);
    for (let i = 1; i < ranked.length; i += 1) assert.ok(ranked[i - 1]!.result!.ev >= ranked[i]!.result!.ev);
  });
});

describe("two-team rule", () => {
  it("never fills the last pick from the only team so far", () => {
    const legs = [
      { key: "a", player: "A", gameKey: "g1", fair: 0.62, team: "NYK" },
      { key: "b", player: "B", gameKey: "g1", fair: 0.61, team: "NYK" },
      { key: "c", player: "C", gameKey: "g2", fair: 0.55, team: "BOS" },
    ];
    assert.deepEqual(
      rankLegs(legs, { minEdge: 0, oneGamePerLeg: false }, 2).map((l) => l.key),
      ["a", "c"],
    );
    // Unknown teams aren't held against an entry.
    assert.deepEqual(
      rankLegs(legs.map((l) => ({ ...l, team: null })), { minEdge: 0, oneGamePerLeg: false }, 2).map((l) => l.key),
      ["a", "b"],
    );
  });
});
