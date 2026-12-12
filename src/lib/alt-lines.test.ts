import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { altLinesFromCheatSheet, mergeAltLines, playersOf, type AltLine } from "@/lib/alt-lines";
import type { CheatSheet } from "@/lib/types";

const sheet: CheatSheet = {
  sport: "nba",
  generatedAt: null,
  pricesAsOf: "2026-12-12T14:00:00Z",
  fetchedAt: null,
  rows: [
    { section: "goblin_demon", adjustedPayout: false, league: "NBA", player: "Isaiah Stewart", team: "MEM", opponent: "MIL", startsAt: "2026-12-12T22:00:00Z", stat: "Rebounds", line: 5.5, tier: "demon", side: "over", fair: 0.36, books: ["novig"], lastGames: 10, lastHits: 4 },
    { section: "adjusted", adjustedPayout: true, league: "NBA", player: "Alex Sarr", team: "WAS", opponent: "CHA", startsAt: null, stat: "Points", line: 8.5, tier: "standard", side: "under", fair: 0.57, books: [], lastGames: null, lastHits: null },
  ],
};

describe("goblin and demon lines", () => {
  it("keeps only alternate More lines from the cheat sheet", () => {
    const lines = altLinesFromCheatSheet(sheet);
    assert.equal(lines.length, 1);
    assert.equal(lines[0]!.tier, "demon");
    assert.equal(lines[0]!.market, 0.36);
  });

  it("merges sources, preferring a priced and newer line", () => {
    const base = altLinesFromCheatSheet(sheet)[0]!;
    const unpriced: AltLine = { ...base, market: null, pricesAsOf: null, source: "board" };
    const newer: AltLine = { ...base, market: 0.4, pricesAsOf: "2026-12-12T15:00:00Z", source: "board" };
    assert.equal(mergeAltLines([[unpriced], [base]])[0]!.market, 0.36);
    assert.equal(mergeAltLines([[base], [newer]])[0]!.market, 0.4);
    assert.equal(mergeAltLines([[base], [{ ...base, tier: "goblin", key: base.key.replace("demon", "goblin") }]]).length, 2);
    assert.deepEqual(playersOf([base, newer]), [{ name: "Isaiah Stewart", team: "MEM" }]);
  });
});
