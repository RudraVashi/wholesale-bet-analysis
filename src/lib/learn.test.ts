import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ExtraPrice, FinishedProp } from "@/lib/extra-books";
import { closeAt, FIT_THROUGH, learnedSummary, lessonsOf, saneCloses, tuningOf, type Learned, type LearnedDay } from "@/lib/learn";
import { moveChance, overAt, spreadFor } from "@/lib/pricing/move";
import { SHEET_LEAN } from "@/lib/pricing/trust";

const close = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} not within ${tol} of ${b}`);
const START = "2026-12-17T00:00:00.000Z";
const DAY = "2026-12-16";

/** A book's close with this no-vig chance of More and a 5% margin. */
const at = (book: string, line: number, over = 0.5, open?: { line: number; over?: number }): ExtraPrice => ({
  book,
  line,
  over: 1 / (over * 1.05),
  under: 1 / ((1 - over) * 1.05),
  changedAt: null,
  ...(open ? { open: { line: open.line, over: 1 / ((open.over ?? 0.5) * 1.05), under: 1 / ((1 - (open.over ?? 0.5)) * 1.05) } } : {}),
});

const prop = (prices: ExtraPrice[], score: number, over: Partial<FinishedProp> = {}): FinishedProp => ({
  league: "NBA",
  player: "Test Player",
  stat: "points",
  startsAt: START,
  prices,
  score,
  ...over,
});

const learnedFrom = (...days: LearnedDay[]): Learned => ({ days: Object.fromEntries(days.map((d) => [`${d.league}|${d.day}`, d])) });

describe("closing prices that can be trusted", () => {
  it("drops stand-in numbers: a yardage line at 0.5, and a close far from where the books opened", () => {
    const yards = prop([at("draftkings", 0.5, 0.5, { line: 62.5 }), at("fanduel", 60.5, 0.5, { line: 61.5 })], 70, { league: "NFL", stat: "receivingyards" });
    assert.deepEqual(saneCloses(yards).map((p) => p.book), ["fanduel"]);
    assert.deepEqual(saneCloses(prop([at("draftkings", 8.5, 0.5, { line: 24.5 })], 20)), []);
    // Three books agreeing outvote a fourth hanging something else.
    const odd = prop([at("draftkings", 24.5), at("fanduel", 25.5), at("caesars", 24.5), at("betmgm", 35.5)], 20);
    assert.deepEqual(saneCloses(odd).map((p) => p.line), [24.5, 25.5, 24.5]);
  });

  it("reads the close at PrizePicks' number, wherever the books hang theirs", () => {
    const c = closeAt(prop([at("draftkings", 27.5), at("fanduel", 27.5)], 20), 25.5)!;
    close(c.over, moveChance(27.5, 0.5, 25.5, spreadFor("NBA", "points")!), 1e-6);
    assert.deepEqual([c.number, c.books], [27.5, 2]);
    assert.equal(closeAt(prop([], 20), 25.5), null);
  });
});

/** Props whose scores land exactly as often as a spread `wide` times the shipped one says. */
function scored(wide: number, count: number): FinishedProp[] {
  const s = spreadFor("NBA", "points")!;
  const truth = { c: s.c * wide, b: s.b };
  return Array.from({ length: count }, (_, i) => {
    const u = (i + 0.5) / count;
    let score = 0;
    while (score < 80 && 1 - overAt(25, score + 0.5, truth) < u) score += 1;
    return prop([at("draftkings", 24.5, overAt(25, 24.5, truth)), at("fanduel", 24.5, overAt(25, 24.5, truth))], score, { player: `P${i}` });
  });
}

describe("learning from a day's games", () => {
  it("widens a stat's spread when scores land further out than it said, and narrows it when closer", () => {
    const wide = tuningOf(learnedFrom(lessonsOf("NBA", DAY, 40, scored(1.5, 400), [], START))).spreads["NBA|points"]!;
    const narrow = tuningOf(learnedFrom(lessonsOf("NBA", DAY, 40, scored(0.65, 400), [], START))).spreads["NBA|points"]!;
    const right = tuningOf(learnedFrom(lessonsOf("NBA", DAY, 40, scored(1, 400), [], START))).spreads["NBA|points"]!;
    assert.ok(wide > 1.1, `wide ${wide}`);
    assert.ok(narrow < 0.92, `narrow ${narrow}`);
    close(right, 1, 0.03);
    // One odd night moves it less than many, and never past about a third.
    const night = tuningOf(learnedFrom(lessonsOf("NBA", DAY, 8, scored(1.5, 30), [], START))).spreads["NBA|points"]!;
    assert.ok(night > 1 && night < wide);
    const lots = Array.from({ length: 20 }, (_, i) => lessonsOf("NBA", `2027-01-${String(i + 1).padStart(2, "0")}`, 40, scored(3, 200), [], START));
    close(tuningOf(learnedFrom(...lots)).spreads["NBA|points"]!, Math.exp(0.3), 1e-9);
  });

  it("leaves the games behind the shipped values out, and stats with no tested spread alone", () => {
    const early = lessonsOf("NBA", FIT_THROUGH, 40, scored(1.5, 200), [{ sheet: 0.6, close: 0.6 }], START);
    assert.deepEqual(tuningOf(learnedFrom(early)), { spreads: {}, sheetLean: SHEET_LEAN });
    const other = lessonsOf("NBA", DAY, 1, [prop([at("draftkings", 4.5)], 6, { stat: "dunks" })], [], START);
    assert.deepEqual(other.spreads, {});
    assert.equal(other.props, 1);
  });

  it("trusts the cheat sheet more when the books' close bears it out, less when it doesn't", () => {
    const day = (close: (sheet: number) => number) =>
      lessonsOf("NBA", DAY, 10, [], [0.62, 0.58, 0.4, 0.36, 0.65, 0.6, 0.35, 0.61].flatMap((s) => Array(40).fill({ sheet: s, close: close(s) })), START);
    const borne = tuningOf(learnedFrom(day((s) => s))).sheetLean;
    const not = tuningOf(learnedFrom(day(() => 0.5))).sheetLean;
    assert.ok(borne > 0.8 && borne <= 1, `${borne}`);
    assert.ok(not < 0.1 && not >= 0, `${not}`);
    assert.equal(tuningOf({ days: {} }).sheetLean, SHEET_LEAN);
  });

  it("checks what a line left at the opening number was worth, and how lopsided markets came in", () => {
    // Opened 22.5 near even, closed 26.5: More 22.5 was well past break-even, and it hit.
    const kept = prop([at("draftkings", 26.5, 0.5, { line: 22.5 }), at("fanduel", 26.5, 0.5, { line: 22.5 })], 25);
    // Opened 70% More (a book's alternate line, not one PrizePicks would hang): left out.
    const tilted = prop([at("draftkings", 26.5, 0.5, { line: 18.5, over: 0.75 })], 25, { player: "B" });
    const threes: FinishedProp = prop([{ book: "draftkings", line: 0.5, over: 1.25, under: 3, changedAt: null }], 0, { player: "C", stat: "3ptmade" });
    const d = lessonsOf("NBA", DAY, 1, [kept, tilted, threes], [], START);
    assert.deepEqual([d.kept.n, d.kept.hit], [1, 1]);
    assert.ok(d.kept.said > 0.6);
    assert.deepEqual([d.lopsided.n, d.lopsided.hit], [1, 0]);
    close(d.lopsided.said, 1 - 1 / 3 / 1.06);
    const s = learnedSummary(learnedFrom(d));
    assert.deepEqual([s.lastDay, s.days, s.games, s.props, s.kept.n], [DAY, 1, 1, 3, 1]);
    // The days behind the shipped values show up only as the last read.
    const only = learnedSummary(learnedFrom({ ...d, day: FIT_THROUGH }));
    assert.deepEqual([only.lastDay, only.days, only.games, only.kept.n], [FIT_THROUGH, 0, 0, 0]);
  });
});
