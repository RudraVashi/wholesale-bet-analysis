import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { altChance, altLinesFromCheatSheet, marketAnchors, mergeAltLines, playersOf, type AltLine, type MarketAnchor } from "@/lib/alt-lines";
import { moveChance, spreadFor } from "@/lib/pricing/move";
import { sheetCounted } from "@/lib/pricing/trust";
import type { CheatRow, CheatSheet } from "@/lib/types";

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

  it("takes sportsbooks' prices over the sheet's alone, however new those are", () => {
    const row = (over: Partial<CheatRow>): CheatSheet => ({ ...sheet, rows: [{ ...sheet.rows[0]!, ...over }] });
    const [alone] = altLinesFromCheatSheet(row({}));
    const [books] = altLinesFromCheatSheet(
      row({
        fair: 0.31,
        basis: "books",
        books: ["draftkings"],
        pricesAsOf: "2026-12-12T12:00:00Z",
        extra: { fair: 0.31, books: ["draftkings"], asOf: "2026-12-12T12:00:00Z", number: 4.5, moved: true },
      }),
    );
    assert.deepEqual([alone!.basis, alone!.moved, alone!.pricesAsOf], ["sheet", false, "2026-12-12T14:00:00Z"]);
    assert.deepEqual([books!.basis, books!.number, books!.moved, books!.pricesAsOf], ["books", 4.5, true, "2026-12-12T12:00:00Z"]);
    assert.equal(mergeAltLines([[alone!], [books!]])[0]!.market, 0.31);
    assert.equal(mergeAltLines([[books!], [alone!]])[0]!.market, 0.31);
  });
});

describe("the desk's chance for an alternate line", () => {
  const line = (over: Partial<AltLine> = {}) => ({ league: "NBA", stat: "Points", line: 20.5, market: null, ...over });
  const at = (l: number, over: number, books = ["fanduel", "novig"], basis: MarketAnchor["basis"] = "books"): MarketAnchor => ({ line: l, over, books, basis });

  it("is the books' price alone, whatever the player's history says", () => {
    assert.deepEqual(altChance(line({ market: 0.7 }), [at(25.5, 0.5)], { history: 0.95 }), { chance: 0.7, from: "market", anchor: null });
  });

  it("is read off another line the books price when none of them is on it", () => {
    const a = at(25.5, 0.5);
    const c = altChance(line(), [a], { history: 0.95, byLogs: () => 0.1 })!;
    assert.deepEqual([c.from, c.anchor], ["implied", a]);
    assert.equal(c.chance, moveChance(25.5, 0.5, 20.5, spreadFor("NBA", "Points")!));
    // A stat with no tested spread goes by the player's own games' spread.
    assert.equal(altChance(line({ stat: "Dunks" }), [a], { history: 0.95, byLogs: () => 0.66 })!.chance, 0.66);
    // So does a number too far off to move a price to.
    assert.equal(altChance(line({ line: 2.5 }), [at(45.5, 0.5)], { byLogs: () => 0.97 })!.chance, 0.97);
  });

  it("is history alone, and says so, only when nothing is priced", () => {
    assert.deepEqual(altChance(line(), undefined, { history: 0.81 }), { chance: 0.81, from: "history", anchor: null });
    assert.equal(altChance(line(), [], {}), null);
    assert.equal(altChance(line({ stat: "Dunks" }), [at(25.5, 0.5)], { history: 0.7 })!.from, "history");
  });

  it("reads off what the desk counts of a line only the sheet prices", () => {
    const row: CheatRow = { ...sheet.rows[0]!, stat: "Points", tier: "standard", side: "under", line: 24.5, fair: 0.6, books: ["fanduel", "novig"] };
    const key = [...marketAnchors([], [{ ...sheet, rows: [row] }]).values()][0]!;
    assert.deepEqual([key[0]!.basis, key[0]!.over], ["sheet", 1 - sheetCounted(0.6)]);
    const counted = [...marketAnchors([], [{ ...sheet, rows: [{ ...row, counted: 0.515, basis: "sheet" }] }]).values()][0]!;
    assert.equal(counted[0]!.over, 1 - 0.515);
  });
});

describe("market anchors", () => {
  it("collects priced lines per player and stat and picks the closest well-priced one", async () => {
    const { bestAnchor, anchorKey } = await import("./alt-lines");
    const sheet = {
      sport: "nba",
      generatedAt: null,
      pricesAsOf: null,
      fetchedAt: null,
      rows: [
        { section: "adjusted", adjustedPayout: true, league: "NBA", player: "Tyrese Maxey", team: "PHI", opponent: "ORL", startsAt: null, stat: "Points", line: 24.5, tier: "standard", side: "under", fair: 0.6, books: ["fanduel", "novig"], lastGames: null, lastHits: null },
        { section: "goblin_demon", adjustedPayout: false, league: "NBA", player: "Tyrese Maxey", team: "PHI", opponent: "ORL", startsAt: null, stat: "Points", line: 29.5, tier: "demon", side: "over", fair: 0.2, books: ["novig"], lastGames: null, lastHits: null },
      ],
    };
    const anchors = marketAnchors([], [sheet as never]).get(anchorKey("NBA", "Tyrese Maxey", "Points"))!;
    assert.equal(anchors.length, 2);
    const main = anchors.find((a) => a.line === 24.5)!;
    assert.ok(Math.abs(main.over - (1 - sheetCounted(0.6))) < 1e-12, "an under price becomes the chance of More, as the desk counts it");
    assert.equal(bestAnchor(anchors, 30.5)?.line, 24.5, "two books beat one, even when farther");
    assert.equal(bestAnchor(anchors.filter((a) => a.line === 29.5), 30.5)?.line, 29.5);
    assert.equal(bestAnchor(undefined, 30.5), null);
    assert.equal(bestAnchor([...anchors, { line: 20.5, over: 0.6, books: ["pinnacle"], basis: "books" }], 30.5)?.line, 20.5, "a sportsbook beats the sheet");
  });
});
