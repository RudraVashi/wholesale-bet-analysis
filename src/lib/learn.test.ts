import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ExtraPrice, FinishedProp } from "@/lib/extra-books";
import { closeAt, FIT_THROUGH, gamesIn, learnedSummary, lessonsOf, plainAhead, plainLesson, PLAIN_NEEDS, saneCloses, tuningOf, type Learned, type LearnedDay } from "@/lib/learn";
import { moveChance, overAt, spreadFor } from "@/lib/pricing/move";
import { fadeAt, fadeShipped, kept, leaning, SHEET_LEAN } from "@/lib/pricing/trust";
import type { TrackLine, TrackObs } from "@/lib/track";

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

/** A tracked line with the readings given, and where the books closed on it. */
let lines = 0;
const tracked = (closeOver: number, last: Partial<TrackObs>, first?: Partial<TrackObs>): TrackLine => {
  const obs = (o: Partial<TrackObs>): TrackObs => ({ at: "2026-12-16T23:30:00.000Z", fair: 0.5, side: "over", books: 1, ...o });
  lines += 1;
  return {
    key: `k${lines}`,
    league: "NBA",
    player: `Player ${lines}`,
    team: "AAA",
    opponent: "BBB",
    startsAt: START,
    stat: "Points",
    line: 20.5,
    tier: "standard",
    adjusted: null,
    books: [],
    first: obs(first ?? last),
    last: obs(last),
    seen: first ? 2 : 1,
    close: { over: closeOver, number: 20.5, books: 5 },
  };
};
/** One only the cheat sheet priced. */
const fromSheet = (sheet: number, closeOver: number) => tracked(closeOver, { fair: sheet, basis: "sheet" });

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
  it("counts a game once, whichever team is named first and however many starts it's listed with", () => {
    const line = (team: string | null, opponent: string | null, startsAt = START) => ({ team, opponent, startsAt });
    assert.equal(gamesIn([line("CLE", "NYK"), line("NYK", "CLE", "2026-12-17T00:10:00.000Z"), line("CLE", "NYK", "2026-12-17T00:10:00.000Z"), line("BKN", "POR")]), 2);
  });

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
    const early = lessonsOf("NBA", FIT_THROUGH, 40, scored(1.5, 200), [fromSheet(0.6, 0.6)], START);
    assert.deepEqual(tuningOf(learnedFrom(early)), { spreads: {}, sheetLean: SHEET_LEAN, fades: {} });
    const other = lessonsOf("NBA", DAY, 1, [prop([at("draftkings", 4.5)], 6, { stat: "dunks" })], [], START);
    assert.deepEqual(other.spreads, {});
    assert.equal(other.props, 1);
  });

  it("trusts the cheat sheet more when the books' close bears it out, less when it doesn't", () => {
    const day = (close: (sheet: number) => number) =>
      lessonsOf("NBA", DAY, 10, [], [0.62, 0.58, 0.4, 0.36, 0.65, 0.6, 0.35, 0.61].flatMap((s) => Array.from({ length: 40 }, () => fromSheet(s, close(s)))), START);
    const borne = tuningOf(learnedFrom(day((s) => s))).sheetLean;
    const not = tuningOf(learnedFrom(day(() => 0.5))).sheetLean;
    assert.ok(borne > 0.8 && borne <= 1, `${borne}`);
    assert.ok(not < 0.1 && not >= 0, `${not}`);
    assert.equal(tuningOf({ days: {} }).sheetLean, SHEET_LEAN);
  });

  it("learns how much of an early price is gone by the start, from what it said and where the books closed", () => {
    // Read eight hours ahead at 60%, then a quarter hour before the start.
    const EARLY = "2026-12-16T16:00:00.000Z";
    const five = { basis: "books" as const, books: 5, extraBooks: 5 };
    const share = kept({ league: "NBA", startsAt: START, at: EARLY, books: 5 });
    const night = (held: number) =>
      lessonsOf(
        "NBA",
        DAY,
        10,
        [],
        Array.from({ length: 300 }, (_, i) => {
          const p = i % 2 ? 0.6 : 0.4;
          const now = leaning(p, held);
          // What it counted was already cut for being early: the lesson goes by what the prices said.
          return tracked(now, { at: "2026-12-16T23:45:00.000Z", fair: now, counted: now, ...five, extra: now }, { at: EARLY, fair: p, counted: leaning(p, share), kept: share, ...five, extra: p });
        }),
        START,
      );
    const far = (d: LearnedDay) => tuningOf(learnedFrom(d)).fades.NBA!;
    const asShipped = night(share);
    assert.equal(asShipped.fade!.n, 600);
    close(far(asShipped), fadeShipped, 1e-9);
    assert.ok(far(night(1)) < fadeShipped - 0.03, "all of it held");
    assert.ok(far(night(0.5)) > fadeShipped + 0.03, "half of it went");
    const early = learnedSummary(learnedFrom(asShipped)).early[0]!;
    assert.deepEqual([early.league, early.lines], ["NBA", 600]);
    close(early.lost, fadeShipped * fadeAt(6), 1e-9);
    // A number newer than its prices lost its lean to news, not to time.
    const news = tracked(0.5, { fair: 0.62, counted: 0.56, early: true, ...five, extra: 0.62 });
    assert.equal(lessonsOf("NBA", DAY, 2, [], [news], START).fade!.n, 0);
    assert.equal(lessonsOf("NBA", DAY, 2, [], [{ ...news, first: { ...news.first, early: undefined }, last: { ...news.last, early: undefined } }], START).fade!.n, 1);
    // Chances only the cheat sheet gave say nothing about it, nor does one book's: that's known to be rough.
    const one = tracked(0.5, { fair: 0.6, counted: 0.6, basis: "books", books: 1, extraBooks: 1, extra: 0.6 });
    assert.equal(lessonsOf("NBA", DAY, 2, [], [fromSheet(0.6, 0.5), one], START).fade!.n, 0);
  });

  it("counts one book's early price for much less, and several books' nearly in full", () => {
    const share = (hours: number, books: number, fades?: Record<string, number>) => kept({ league: "NBA", startsAt: START, at: Date.parse(START) - hours * 3600_000, books }, fades);
    assert.equal(share(0.25, 1), 1);
    // What 303 games of PrizePicks' real lines showed.
    close(share(1, 1), 0.89, 0.03);
    close(share(6, 1), 0.67, 0.03);
    close(share(6, 2), 0.94, 0.02);
    close(share(1, 5), 0.98, 0.01);
    // Later nights only move what several books' prices keep.
    assert.ok(share(6, 5, { NBA: 0.3 }) < 0.85);
    assert.equal(share(6, 1, { NBA: 0 }), share(6, 1));
    assert.equal(kept({ league: "NBA", startsAt: null, at: START, books: 5 }), 1);
    assert.equal(kept({ league: "NBA", startsAt: START, at: null, books: 5 }), 1);
    close(leaning(0.6, 1), 0.6);
    assert.ok(leaning(0.6, 0.8) < 0.6 && leaning(0.4, 0.8) > 0.4);
    close(leaning(leaning(0.6, 0.8), 1 / 0.8), 0.6, 1e-9);
  });

  it("keeps score of whether four or more sportsbooks' own chance beats the trimmed one", () => {
    const books = ["draftkings", "fanduel", "caesars", "betmgm", "espnbet"];
    const usual = spreadFor("NBA", "points")!;
    /** Ten players a game whose points average `mean`, with the sportsbooks giving 58% to More than 24.5 (a mean of about 27). */
    const night = (mean: number, games: number, count = 5) =>
      Array.from({ length: games * 10 }, (_, i) => {
        const u = (i + 0.5) / (games * 10);
        let score = 0;
        while (score < 80 && 1 - overAt(mean, score + 0.5, usual) < u) score += 1;
        return prop(books.slice(0, count).map((b) => at(b, 24.5, 0.58)), score, { player: `P${i}`, game: `g${i % games}` });
      });
    const careful = plainLesson(night(29, 40));
    assert.equal(careful.games, 40);
    assert.ok(careful.n > 1900 && careful.n < 2000, "five numbers a prop, less the ones players landed on");
    assert.ok(plainAhead(careful) > 2, `the lean was all there, and more: ${plainAhead(careful)}`);
    assert.ok(plainAhead(plainLesson(night(25, 40))) < -2, "or it was a coin flip after all");
    assert.deepEqual(plainLesson(night(29, 4, 3)), { games: 0, n: 0, d: 0, dd: 0, dn: 0, nn: 0 }, "three sportsbooks say too little");
    assert.equal(plainAhead(plainLesson([])), 0);
    // A number the player landed on says nothing.
    assert.equal(plainLesson([prop(books.map((b) => at(b, 20.5)), 21)]).n, 4);
    // The games behind it so far, and a night's on top. A day read before it was kept adds nothing.
    const start = learnedSummary({ days: {} }).plain;
    assert.equal(start.games, 381);
    assert.ok(start.ahead > 2.5 && start.ahead < PLAIN_NEEDS, `${start.ahead}`);
    const day = lessonsOf("NBA", DAY, 40, night(29, 40), [], START);
    const then = learnedSummary(learnedFrom(day)).plain;
    assert.equal(then.games, 421);
    assert.ok(then.ahead > start.ahead);
    assert.deepEqual(learnedSummary(learnedFrom({ ...day, plain: undefined })).plain, start);
    assert.deepEqual(learnedSummary(learnedFrom({ ...day, day: FIT_THROUGH })).plain, start);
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
