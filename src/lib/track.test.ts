import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  analyze,
  basisOf,
  chanceOf,
  closingLines,
  countedOf,
  favouredSide,
  filterLines,
  gameDay,
  marketShift,
  mergeRows,
  MOVE_MIN,
  sheetChance,
  trackKey,
  TWO_PICK_BREAK_EVEN,
  wilson,
  type TrackDay,
  type TrackLine,
  type TrackObs,
} from "@/lib/track";
import { logit } from "@/lib/pricing/odds";
import { countedOver, noiseOf, sheetCounted } from "@/lib/pricing/trust";
import type { CheatRow, Side } from "@/lib/types";

const START = "2026-12-15T01:00:00.000Z"; // 8 PM Eastern on Dec 14

const row = (player: string, fair: number | null, over: Partial<CheatRow> = {}): CheatRow => ({
  section: "priced",
  adjustedPayout: false,
  league: "NBA",
  player,
  team: "BOS",
  opponent: "NYK",
  startsAt: START,
  stat: "Points",
  line: 20.5,
  tier: "standard",
  side: "over",
  fair,
  books: ["fanduel", "novig"],
  lastGames: null,
  lastHits: null,
  ...over,
});

/** A reading two sportsbooks set, counted in full. */
const read = (fair: number, over: Partial<TrackObs> = {}): TrackObs => ({
  at: "2026-12-14T20:00:00.000Z",
  fair,
  side: "over" as Side,
  books: 2,
  basis: "books",
  counted: over.fair ?? fair,
  sheet: null,
  extra: fair,
  extraBooks: 2,
  ...over,
});

/** A graded line: the desk gave More a chance of `fair`, and `won` is the side that won. */
const graded = (i: number, fair: number, won: "over" | "under", over: Partial<TrackLine> = {}): TrackLine => {
  const obs = read(fair);
  return {
    key: `k${i}`,
    league: "NBA",
    player: `Player ${i}`,
    team: "BOS",
    opponent: "NYK",
    startsAt: START,
    stat: "Points",
    line: 20.5,
    tier: "standard",
    adjusted: false,
    books: ["fanduel", "novig"],
    first: obs,
    last: obs,
    seen: 1,
    result: won,
    actual: won === "over" ? 25 : 15,
    ...over,
  };
};

describe("track: saving prices", () => {
  it("files a line under its US Eastern game day", () => {
    assert.equal(gameDay(START), "2026-12-14");
    assert.equal(gameDay("2026-12-15T05:30:00.000Z"), "2026-12-15");
  });

  it("keeps the first and last price, and ignores unpriced, post-start and repeated readings", () => {
    const days: Record<string, TrackDay> = {};
    const t1 = new Date("2026-12-14T15:00:00.000Z");
    assert.deepEqual(mergeRows(days, [row("A", 0.55), row("B", null)], t1), ["2026-12-14"]);
    const key = trackKey(row("A", 0.55));
    assert.equal(Object.keys(days["2026-12-14"]!.lines).length, 1);

    // The same reading again changes nothing.
    assert.deepEqual(mergeRows(days, [row("A", 0.6)], t1), []);
    const t2 = new Date("2026-12-14T20:00:00.000Z");
    mergeRows(days, [row("A", 0.61, { side: "under", books: ["fanduel"] })], t2);
    const l = days["2026-12-14"]!.lines[key]!;
    assert.equal(l.first.fair, 0.55);
    assert.equal(l.last.fair, 0.61);
    assert.equal(l.last.side, "under");
    assert.equal(l.last.books, 1);
    assert.equal(l.seen, 2);

    // A reading after the start isn't a pregame price.
    assert.deepEqual(mergeRows(days, [row("A", 0.7)], new Date("2026-12-15T02:00:00.000Z")), []);
    assert.equal(days["2026-12-14"]!.lines[key]!.last.fair, 0.61);
  });

  it("counts one line per player, stat and game, the last one priced", () => {
    const early = graded(1, 0.6, "over", { line: 20.5, player: "Same" });
    const late = graded(2, 0.55, "under", { line: 21.5, player: "Same", last: { at: "2026-12-14T23:00:00.000Z", fair: 0.55, side: "over", books: 2 } });
    assert.deepEqual(closingLines([early, late]).map((l) => l.key), ["k2"]);
  });

  it("saves who set the chance and what the desk counted", () => {
    const days: Record<string, TrackDay> = {};
    const books = row("A", 0.6, { basis: "books", counted: 0.594, sheetFair: 0.7, extra: { fair: 0.6, books: ["pinnacle"], asOf: "x" } });
    const sheet = row("B", 0.6, { basis: "sheet", counted: 0.523 });
    mergeRows(days, [books, sheet], new Date("2026-12-14T15:00:00.000Z"));
    const at = (r: CheatRow) => days["2026-12-14"]!.lines[trackKey(r)]!;
    assert.deepEqual([at(books).last.basis, at(books).last.counted], ["books", 0.594]);
    assert.equal(countedOf(at(books), "under"), 1 - 0.594);
    assert.deepEqual([at(sheet).last.basis, countedOf(at(sheet), "over")], ["sheet", 0.523]);
  });

  it("reads lines saved while the sheet was still averaged in the way the desk prices now", () => {
    const at = "2026-12-14T20:00:00.000Z";
    // Saved as More 52% (sheet 60%, the books 44%): the books alone say Less.
    const joined = graded(1, 0.52, "under", { last: { at, fair: 0.52, side: "over", books: 4, sheet: 0.6, extra: 0.44, extraBooks: 3 } });
    assert.equal(basisOf(joined.last), "books");
    assert.equal(favouredSide(joined), "under");
    assert.ok(Math.abs(chanceOf(joined.last, "under") - 0.56) < 1e-12);
    const want = countedOver(0.56, noiseOf([{ y: logit(0.56), w: 1, n: 3 }]));
    assert.ok(Math.abs(countedOf(joined, "under") - want) < 1e-9);
    const alone = graded(2, 0.6, "over", { last: { at, fair: 0.6, side: "over", books: 2 } });
    assert.equal(basisOf(alone.last), "sheet");
    assert.ok(Math.abs(countedOf(alone, "over") - sheetCounted(0.6)) < 1e-12);
    // Goblins' sheet chances hold up, so they count in full.
    assert.equal(countedOf({ ...alone, tier: "goblin" }, "over"), 0.6);
  });
});

describe("track: extra books", () => {
  const AT = "2026-12-14T20:00:00.000Z";
  const extra = (fair: number, sheet: number | null, extraFair: number, books = 4): TrackObs => ({
    at: AT,
    fair,
    side: "over",
    books,
    sheet,
    extra: extraFair,
    extraBooks: 2,
  });

  it("saves the sheet's chance and the extra books' apart", () => {
    const days: Record<string, TrackDay> = {};
    const joined = row("A", 0.6, { sheetFair: 0.55, extra: { fair: 0.64, books: ["pinnacle", "draftkings"], asOf: "2026-12-14T14:50:00.000Z" } });
    const alone = row("C", 0.58, { books: ["pinnacle"], sheetFair: null, extra: { fair: 0.58, books: ["pinnacle"], asOf: "2026-12-14T14:50:00.000Z" } });
    mergeRows(days, [joined, row("B", 0.57), alone], new Date("2026-12-14T15:00:00.000Z"));
    const a = days["2026-12-14"]!.lines[trackKey(joined)]!;
    assert.deepEqual([a.last.fair, a.last.sheet, a.last.extra, a.last.extraBooks], [0.6, 0.55, 0.64, 2]);
    assert.equal("extra" in days["2026-12-14"]!.lines[trackKey(row("B", 0.57))]!.last, false);
    assert.equal(days["2026-12-14"]!.lines[trackKey(alone)]!.last.sheet, null);
  });

  it("reads a move from the same books both times", () => {
    const plain: TrackObs = { at: AT, fair: 0.6, side: "over", books: 2 };
    assert.ok(Math.abs(sheetChance(plain, "under")! - 0.4) < 1e-12);
    assert.equal(sheetChance(extra(0.62, 0.55, 0.66), "over"), 0.55);
    assert.equal(sheetChance(extra(0.6, null, 0.6), "over"), null);

    // The desk's price went 52% → 60% because books joined; the sheet's own books moved 1 point.
    const joined = graded(1, 0.6, "over", { first: { at: "2026-12-14T15:00:00.000Z", fair: 0.52, side: "over", books: 2 }, last: extra(0.6, 0.53, 0.66) });
    // The sheet stopped pricing it, so no move can be read.
    const unknown = graded(2, 0.6, "over", { first: { at: "2026-12-14T15:00:00.000Z", fair: 0.5, side: "over", books: 2 }, last: extra(0.6, null, 0.6, 2) });
    const r = analyze([joined, unknown]);
    assert.equal(r.moved, null);
    assert.equal(r.steady!.n, 1);
    // The same two extra books at both readings say it best.
    const same = graded(3, 0.6, "over", { first: extra(0.5, 0.5, 0.52), last: extra(0.6, 0.5, 0.61) });
    assert.ok(Math.abs(marketShift(same)! - 0.09) < 1e-12);
    assert.equal(marketShift(unknown), null);
  });

  it("compares the sheet, the extra books and both on graded lines", () => {
    const lines = [
      // Both favour More; More won.
      graded(1, 0.6, "over", { last: extra(0.6, 0.56, 0.64) }),
      // Both favour More; Less won.
      graded(2, 0.6, "under", { last: extra(0.6, 0.58, 0.62) }),
      // The sheet leaned Less, the extra books More; the desk took More, and More won.
      graded(3, 0.55, "over", { last: extra(0.55, 0.45, 0.62) }),
      // No extra books: left out.
      graded(4, 0.6, "under"),
    ];
    const b = analyze(lines).books!;
    assert.equal(b.n, 3);
    assert.deepEqual([b.agree!.n, b.agree!.actual, b.disagree!.n, b.disagree!.actual], [2, 0.5, 1, 1]);
    const L = (p: number, hit: boolean) => -Math.log(hit ? p : 1 - p);
    const mid = (x: number, y: number) => 1 / (1 + Math.exp(-(logit(x) + logit(y)) / 2));
    assert.ok(Math.abs(b.sheet - (L(0.56, true) + L(0.58, false) + L(0.45, true)) / 3) < 1e-12);
    assert.ok(Math.abs(b.extra - (L(0.64, true) + L(0.62, false) + L(0.62, true)) / 3) < 1e-12);
    assert.ok(Math.abs(b.blend - (L(mid(0.56, 0.64), true) + L(mid(0.58, 0.62), false) + L(mid(0.45, 0.62), true)) / 3) < 1e-12);
    assert.equal(analyze([graded(5, 0.6, "over")]).books, null);
  });
});

describe("track: against the close", () => {
  it("sets what the desk said next to where the books closed, by who priced it", () => {
    const at = "2026-12-14T20:00:00.000Z";
    const lines = [
      graded(1, 0.62, "over", { close: { over: 0.6, number: 22.5, books: 5 } }),
      graded(2, 0.6, "under", { close: { over: 0.58, number: 20.5, books: 4 } }),
      // Not graded yet: its close still counts.
      graded(3, 0.4, "under", { result: undefined, actual: undefined, close: { over: 0.45, number: 19.5, books: 3 } }),
      graded(4, 0.6, "over", { last: { at, fair: 0.6, side: "over", books: 2, basis: "sheet", counted: 0.523 }, close: { over: 0.5, number: 20.5, books: 4 } }),
      // No close, or not a standard line: left out.
      graded(5, 0.7, "over", { close: null }),
      graded(6, 0.8, "over", { tier: "goblin", close: { over: 0.8, number: 24.5, books: 3 } }),
    ];
    const rows = new Map(analyze(lines).close.map((r) => [r.label, r]));
    const books = rows.get("Priced by sportsbooks")!;
    assert.equal(books.n, 3);
    assert.ok(Math.abs(books.said - (0.62 + 0.6 + 0.6) / 3) < 1e-12);
    assert.ok(Math.abs(books.close - (0.6 + 0.58 + 0.55) / 3) < 1e-12);
    assert.deepEqual([books.hit!.n, books.hit!.actual], [2, 0.5]);
    const sheet = rows.get("Cheat sheet only")!;
    assert.deepEqual([sheet.n, sheet.said, sheet.counted, sheet.close], [1, 0.6, 0.523, 0.5]);
    assert.equal(rows.get("Worth playing (counted at break-even or better)")!.n, 3);
    assert.deepEqual(analyze([graded(9, 0.6, "over")]).close, []);
  });
});

describe("track: the report", () => {
  it("Wilson range brackets the rate and narrows with more lines", () => {
    const [lo, hi] = wilson(60, 100);
    assert.ok(lo < 0.6 && hi > 0.6);
    assert.ok(Math.abs(lo - 0.502) < 0.002 && Math.abs(hi - 0.691) < 0.002);
    const [lo2, hi2] = wilson(600, 1000);
    assert.ok(hi2 - lo2 < hi - lo);
  });

  it("scores the favoured side, sorts lines into bands, and leaves out pushes and voids", () => {
    const lines = [
      ...Array.from({ length: 6 }, (_, i) => graded(i, 0.62, i < 4 ? "over" : "under")),
      ...Array.from({ length: 4 }, (_, i) => graded(10 + i, 0.53, i < 2 ? "over" : "under")),
      // Favoured side Less at 56%: written as Over at 44%.
      graded(20, 0.44, "under"),
      graded(21, 0.6, "over", { result: "push", actual: 20.5, line: 20.5 }),
      graded(22, 0.6, "over", { result: "void", actual: null }),
      graded(23, 0.6, "over", { result: undefined, actual: undefined }),
    ];
    const r = analyze(lines);
    assert.equal(r.saved, 14);
    assert.equal(r.graded, 11);
    assert.equal(r.pushes, 1);
    assert.equal(r.voids, 1);
    assert.equal(r.waiting, 1);
    assert.equal(r.overall!.n, 11);
    assert.equal(r.overall!.actual, 7 / 11);
    assert.ok(Math.abs(r.overall!.predicted - (6 * 0.62 + 4 * 0.53 + 0.56) / 11) < 1e-9);
    // Priced at or above 57.7%: only the six at 62%.
    assert.equal(r.playable!.n, 6);
    assert.equal(r.playable!.actual, 4 / 6);
    assert.ok(Math.abs(r.threshold - TWO_PICK_BREAK_EVEN) < 1e-12);
    const bands = r.calibration.map((b) => [b.lo, b.n]);
    assert.deepEqual(bands, [
      [0.525, 4],
      [0.55, 1],
      [0.6, 6],
    ]);
    assert.deepEqual(
      r.bySide.map((g) => [g.label, g.n]),
      [
        ["More", 10],
        ["Less", 1],
      ],
    );
  });

  it("counts a moved line from the side the market moved toward", () => {
    const moved = graded(1, 0.6, "under", { first: read(0.52, { at: "2026-12-14T15:00:00.000Z", side: "under" }) });
    // Over went from 48% to 60%: moved toward Over by 12 points, and Under won.
    const steady = graded(2, 0.58, "over", { first: read(0.58 - MOVE_MIN / 2, { at: "2026-12-14T15:00:00.000Z" }) });
    const r = analyze([moved, steady]);
    assert.equal(r.moved!.n, 1);
    assert.equal(r.moved!.predicted, 0.6);
    assert.equal(r.moved!.actual, 0);
    assert.equal(r.steady!.n, 1);
    assert.equal(r.steady!.actual, 1);
  });

  it("checks player history against the market, splitting where they agree", () => {
    const lines = [
      graded(1, 0.6, "over", { hist: { over: 0.7, games: 20 } }),
      graded(2, 0.6, "over", { hist: { over: 0.65, games: 20 } }),
      graded(3, 0.6, "over", { hist: { over: 0.3, games: 20 } }),
      graded(4, 0.6, "under", { hist: { over: 0.35, games: 20 } }),
      // Too few earlier games to count.
      graded(5, 0.6, "under", { hist: { over: 0.2, games: 3 } }),
      graded(6, 0.6, "under"),
    ];
    const h = analyze(lines).history!;
    assert.equal(h.n, 4);
    assert.equal(h.agree!.n, 2);
    assert.equal(h.agree!.actual, 1);
    assert.equal(h.disagree!.n, 2);
    assert.equal(h.disagree!.actual, 0.5);
    assert.ok(Math.abs(h.market - (3 * -Math.log(0.6) - Math.log(0.4)) / 4) < 1e-12);
    // History is right on three of four lines here, so it and the blend both beat the market
    // (averaging in log-odds can beat both inputs: 0.5905 blend, 0.6056 history, 0.6122 market).
    assert.ok(Math.abs(h.history - 0.6056) < 1e-3);
    assert.ok(Math.abs(h.blend - 0.5905) < 1e-3);
    assert.ok(h.blend < h.history && h.history < h.market);
  });

  it("filters by league, books and payout", () => {
    const lines = [
      graded(1, 0.6, "over"),
      graded(2, 0.6, "over", { league: "NFL" }),
      graded(3, 0.6, "over", { last: { at: "2026-12-14T20:00:00.000Z", fair: 0.6, side: "over", books: 1 } }),
      graded(4, 0.6, "over", { adjusted: true }),
    ];
    assert.deepEqual(filterLines(lines, { league: "NFL" }).map((l) => l.key), ["k2"]);
    assert.deepEqual(filterLines(lines, { minBooks: 2 }).map((l) => l.key), ["k1", "k2", "k4"]);
    assert.deepEqual(filterLines(lines, { standardOnly: true }).map((l) => l.key), ["k1", "k2", "k3"]);
  });

  it("leaves out lines last priced by a chance the desk no longer uses", () => {
    const sheetOnly = { at: "2026-12-14T20:00:00.000Z", fair: 0.45, side: "over" as Side, books: 2 };
    const lines = [
      graded(1, 0.45, "over", { tier: "demon", books: ["novig", "polymarket"], last: sheetOnly }),
      graded(2, 0.45, "over", { tier: "demon", books: ["novig", "kalshi"], last: sheetOnly }),
      // Sportsbooks set this one, so what the sheet leaned on doesn't matter.
      graded(3, 0.45, "over", { tier: "demon", books: ["novig", "polymarket"] }),
      // A standard line keeps a quarter of the sheet's lean, so Polymarket in the mix is fine there, and Polymarket alone isn't.
      graded(4, 0.55, "over", { books: ["novig", "polymarket"], last: sheetOnly }),
      graded(5, 0.55, "over", { books: ["polymarket"], last: { ...sheetOnly, books: 1 } }),
    ];
    assert.deepEqual(filterLines(lines, {}).map((l) => l.key), ["k2", "k3", "k4"]);
  });
});
