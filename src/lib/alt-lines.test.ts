import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  altChance,
  altChances,
  altLinesFromCheatSheet,
  anchorKey,
  anchorsFor,
  marketAnchors,
  mergeAltLines,
  playersOf,
  type AltLine,
  type MarketAnchor,
} from "@/lib/alt-lines";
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

  it("says why a chance the sheet gave isn't used, until something else prices the line", () => {
    const [thin] = altLinesFromCheatSheet({ ...sheet, rows: [{ ...sheet.rows[0]!, fair: null, unused: "thin", books: ["novig", "polymarket"] }] });
    assert.deepEqual([thin!.market, thin!.basis, thin!.books, thin!.unused], [null, null, [], "thin"]);
    const board: AltLine = { ...thin!, unused: undefined, source: "board" };
    assert.equal(mergeAltLines([[board], [thin!]])[0]!.unused, "thin");
    assert.equal(mergeAltLines([[thin!], [{ ...board, market: 0.3, basis: "books", books: ["novig"] }]])[0]!.unused, undefined);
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
    // So does a number too far off to move a price to, unless another price is near enough.
    assert.equal(altChance(line({ line: 2.5 }), [at(45.5, 0.5)], { byLogs: () => 0.97 })!.chance, 0.97);
    assert.equal(altChance(line({ line: 2.5 }), [at(45.5, 0.5), at(6.5, 0.6, ["novig"], "sheet")], { byLogs: () => 0.97 })!.anchor!.line, 6.5);
  });

  it("takes the next best reading when the player's other numbers rule one out", () => {
    const [far, near] = [at(25.5, 0.5), at(19.5, 0.85, ["novig"], "sheet")];
    assert.equal(altChance(line({ line: 18.5 }), [far, near])!.anchor, far);
    assert.equal(altChance(line({ line: 18.5 }), [far, near], { fits: (p) => p >= 0.85 })!.anchor, near);
    // History never stands in for prices that don't fit.
    assert.equal(altChance(line({ line: 18.5 }), [far], { fits: (p) => p >= 0.85, history: 0.9 }), null);
    assert.equal(altChance(line({ line: 18.5 }), [], { fits: (p) => p >= 0.85, history: 0.8 }), null);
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

describe("a player's goblins and demons together", () => {
  const START = "2026-12-17T00:00:00.000Z";
  const alt = (line: number, market: number | null, over: Partial<AltLine> = {}): AltLine => ({
    key: `paul george|${over.stat ?? "steals"}|${line}|${over.startsAt ?? START}`,
    league: "NBA",
    player: "Paul George",
    team: "PHI",
    opponent: "ORL",
    stat: "Steals",
    line,
    tier: "goblin",
    startsAt: START,
    gameKey: "g",
    market,
    books: market == null ? [] : ["novig"],
    basis: market == null ? null : "sheet",
    number: null,
    moved: false,
    pricesAsOf: null,
    source: "cheatsheet",
    ...over,
  });
  const on = (stat: string, ...list: MarketAnchor[]) => new Map([[anchorKey("NBA", "Paul George", stat), list]]);
  const normal = (line: number, over: number, more: Partial<MarketAnchor> = {}): MarketAnchor => ({ line, over, books: ["fanduel", "novig"], basis: "books", standard: true, startsAt: START, ...more });

  it("reads half a steal and 2.5 steals off the normal line when neither has a price worth using", () => {
    const lines = [alt(0.5, null), alt(2.5, null, { tier: "demon" })];
    const got = altChances(lines, on("Steals", normal(1.5, 0.42)));
    const [easy, hard] = lines.map((l) => got.get(l.key)!);
    assert.deepEqual([easy!.from, hard!.from], ["implied", "implied"]);
    assert.ok(easy!.chance > 0.7 && hard!.chance < 0.25, `${easy!.chance} ${hard!.chance}`);
  });

  it("keeps a price that stands, and reads one that doesn't off the better-backed line", () => {
    const s = spreadFor("NBA", "Points")!;
    const lines = [alt(19.5, 0.76, { stat: "Points" }), alt(29.5, 0.52, { stat: "Points", tier: "demon" })];
    const got = altChances(lines, on("Points", normal(24.5, 0.5)));
    assert.deepEqual(got.get(lines[0]!.key), { chance: 0.76, from: "market", anchor: null });
    const demon = got.get(lines[1]!.key)!;
    assert.deepEqual([demon.from, demon.anchor!.line, demon.chance], ["implied", 24.5, moveChance(24.5, 0.5, 29.5, s)]);
  });

  it("fits a number nobody prices between the ones somebody does", () => {
    // 19.5 has an odd price, high but possible. Read off the normal line, 18.5 would come out below it.
    const lines = [alt(19.5, 0.86, { stat: "Points" }), alt(18.5, null, { stat: "Points" })];
    const got = altChances(lines, on("Points", normal(24.5, 0.5)));
    assert.ok(moveChance(24.5, 0.5, 18.5, spreadFor("NBA", "Points")!) < 0.86);
    assert.equal(got.get(lines[1]!.key)!.anchor!.line, 19.5);
    assert.ok(got.get(lines[1]!.key)!.chance > 0.86);
  });

  it("never sets one game's numbers against another's", () => {
    const later = "2026-12-19T00:00:00.000Z";
    const lines = [alt(0.5, 0.6), alt(0.5, null, { startsAt: later })];
    const got = altChances(lines, on("Steals", normal(1.5, 0.65, { startsAt: later })));
    assert.equal(got.get(lines[0]!.key)!.from, "market");
    assert.equal(got.get(lines[1]!.key)!.from, "implied");
    assert.ok(got.get(lines[1]!.key)!.chance > 0.65);
  });

  it("never rates an easier number less likely than a harder one, whatever the prices say", () => {
    let seed = 20261216;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    let shown = 0;
    for (let i = 0; i < 3000; i += 1) {
      // Every kind of stat, "Dunks" having no tested spread; some lines priced (often absurdly), some not, some with games to go by.
      const stat = ["Points", "Steals", "Rebounds", "Dunks"][Math.floor(rnd() * 4)]!;
      const step = stat === "Points" ? 5 : 1;
      const mid = stat === "Points" ? 24.5 : 2.5 + Math.floor(rnd() * 4);
      const lines = [-2, -1, 1, 2, 3]
        .filter(() => rnd() < 0.75)
        .map((k) => mid + k * step)
        .filter((n) => n > 0)
        .map((n) => alt(n, rnd() < 0.5 ? 0.02 + 0.96 * rnd() : null, { stat, basis: rnd() < 0.5 ? "books" : "sheet", tier: n < mid ? "goblin" : "demon" }));
      const main = rnd() < 0.7 ? [normal(mid, 0.4 + 0.2 * rnd(), { basis: rnd() < 0.5 ? "books" : "sheet" })] : [];
      const extra = rnd() < 0.4 ? [normal(mid + 4 * step, 0.9 * rnd() + 0.05, { standard: false, books: ["novig"] })] : [];
      const got = altChances(lines, on(stat, ...main, ...extra), () => (rnd() < 0.5 ? { byLogs: () => 0.05 + 0.9 * rnd(), history: rnd() } : {}));
      const chances = [
        ...lines.flatMap((l) => {
          const c = got.get(l.key);
          return c ? [{ line: l.line, chance: c.chance }] : [];
        }),
        ...main.map((m) => ({ line: m.line, chance: m.over })),
      ].sort((a, b) => a.line - b.line);
      shown += chances.length - main.length;
      for (let j = 1; j < chances.length; j += 1) {
        assert.ok(chances[j - 1]!.chance >= chances[j]!.chance, `${stat} ${i}: ${JSON.stringify(chances)}`);
        assert.ok(chances[j]!.chance > 0 && chances[j]!.chance < 1);
      }
      // A price that's shown as the line's own is the line's own.
      for (const l of lines) if (got.get(l.key)?.from === "market") assert.equal(got.get(l.key)!.chance, l.market);
    }
    assert.ok(shown > 5000, `${shown} chances shown`);
  });
});

describe("market anchors", () => {
  it("collects priced lines per player and stat and picks the closest well-priced one", () => {
    const bestAnchor = (list: MarketAnchor[] | undefined, line: number) => anchorsFor(list, line)[0] ?? null;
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
