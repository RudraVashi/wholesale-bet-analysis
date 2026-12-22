import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { indexFeeds, type ExtraProp } from "@/lib/extra-books";
import {
  bestPage,
  canReread,
  gameStarts,
  leftBehind,
  MAX_CREDITS,
  pagesLeft,
  pregameRecord,
  shareBegun,
  statScores,
  whenToLook,
  type Allowance,
  type Night,
  type NightPick,
} from "@/lib/pregame";
import { canonStatKey } from "@/lib/research";

const NOW = Date.parse("2026-12-16T23:00:00Z");
const MIN = 60_000;
const at = (minutes: number) => new Date(NOW + minutes * MIN).toISOString();

/** Decimal odds of both sides for a chance of More, with a usual sportsbook cut. */
const odds = (over: number) => ({ over: 1 / (over * 1.05), under: 1 / ((1 - over) * 1.05) });
/** Two books that opened at 24.5 near even and now make it `over` there. */
const moved = (over: number, open = 0.5) =>
  ["draftkings", "fanduel"].map((book) => ({ book, line: 24.5, ...odds(over), changedAt: null, open: { line: 24.5, ...odds(open) } }));

let n = 0;
const prop = (game: string, minutes: number, over: number, stat = "Points"): ExtraProp => ({
  league: "NBA",
  player: `Player ${++n}`,
  stat: canonStatKey(stat),
  startsAt: at(minutes),
  game,
  prices: moved(over),
});
const index = (props: ExtraProp[]) => indexFeeds([{ source: "sgo", league: "NBA", fetchedAt: new Date(NOW).toISOString(), props }], NOW);
/** Enough lines that moved a lot in a game to make one good pick there likely. */
const ripe = (game: string, minutes: number, stat?: string) => Array.from({ length: 8 }, () => prop(game, minutes, 0.62, stat));

describe("before games: when to look", () => {
  it("starts 90 minutes before the next game and waits until then", () => {
    assert.deepEqual(whenToLook([], NOW), { active: false, first: null, opens: null });
    const later = whenToLook([NOW + 180 * MIN, NOW + 240 * MIN], NOW);
    assert.deepEqual(later, { active: false, first: NOW + 180 * MIN, opens: NOW + 90 * MIN });
    assert.equal(whenToLook([NOW + 90 * MIN], NOW).active, true);
    assert.equal(whenToLook([NOW + 91 * MIN], NOW).active, false);
  });

  it("goes quiet between an afternoon's games and the night's", () => {
    const starts = [NOW - 10 * MIN, NOW + 240 * MIN];
    assert.deepEqual(whenToLook(starts, NOW), { active: false, first: NOW + 240 * MIN, opens: NOW + 150 * MIN });
  });

  it("only goes by leagues several sportsbooks price", () => {
    const starts = gameStarts([
      { league: "NBA", startsAt: at(60) },
      { league: "nhl", startsAt: at(90) },
      { league: "NBA", startsAt: at(60) },
      { league: "SOCCER", startsAt: at(5) },
      { league: "CBB", startsAt: at(5) },
      { league: "NFL", startsAt: null },
    ]);
    assert.deepEqual(starts, [NOW + 60 * MIN, NOW + 90 * MIN]);
  });
});

describe("before games: which lines get left behind", () => {
  const chance = (over: number, open?: number) => leftBehind(moved(over, open).map((p) => ({ ...p, source: "sgo" as const, fetchedAt: at(0) })), "NBA", "points");

  it("goes by how far the books have moved since they opened", () => {
    assert.equal(chance(0.6), 0.15);
    assert.equal(chance(0.4), 0.15);
    assert.equal(chance(0.555), 0.07);
    assert.equal(chance(0.51), 0.01);
  });

  it("leaves out lines PrizePicks wouldn't post as a normal pick, and those it can't tell about", () => {
    assert.equal(chance(0.66, 0.58), null);
    const one = moved(0.6).slice(0, 1).map((p) => ({ ...p, source: "sgo" as const, fetchedAt: at(0) }));
    assert.equal(leftBehind(one, "NBA", "points"), null);
    const noOpening = moved(0.6).map((p) => ({ ...p, open: undefined, source: "sgo" as const, fetchedAt: at(0) }));
    assert.equal(leftBehind(noOpening, "NBA", "points"), null);
    // A stand-in number isn't a move.
    const junk = moved(0.6).map((p) => ({ ...p, open: { ...p.open, line: 0.5 }, source: "sgo" as const, fetchedAt: at(0) }));
    assert.equal(leftBehind(junk, "NBA", "points"), null);
  });
});

describe("before games: which page to buy", () => {
  it("takes the stat that should hold good picks in the most games", () => {
    const props = [
      ...ripe("a", 60, "Assists"),
      ...ripe("b", 60, "Assists"),
      ...ripe("c", 90, "Assists"),
      // As many lines, all from one game: an entry can only use one of them.
      ...Array.from({ length: 24 }, () => prop("a", 60, 0.62, "Points")),
    ];
    const p = bestPage({ index: index(props), now: NOW })!;
    assert.deepEqual([p.league, p.stat, p.from], ["NBA", "Assists", at(60)]);
    // The window ends after the last game's start, which the API leaves out otherwise.
    assert.ok(Date.parse(p.to) > NOW + 90 * MIN && Date.parse(p.to) < NOW + 92 * MIN);
    // Half of what the books' moves promise, until pages have shown better.
    assert.ok(p.worth > 0.9 && p.worth < 1.5, String(p.worth));
    assert.equal(p.lines, 26);
  });

  it("uses PrizePicks' own name for the stat", () => {
    const props = ["a", "b", "c"].flatMap((g) => ripe(g, 60, "Pts+Rebs+Asts"));
    assert.equal(bestPage({ index: index(props), now: NOW })!.stat, "Pts+Rebs+Asts");
  });

  it("buys nothing when little has moved, or for one game", () => {
    const quiet = ["a", "b", "c", "d", "e"].flatMap((g) => Array.from({ length: 10 }, () => prop(g, 60, 0.51)));
    assert.equal(bestPage({ index: index(quiet), now: NOW }), null);
    assert.equal(bestPage({ index: index([...ripe("a", 60), ...ripe("a", 60)]), now: NOW }), null);
  });

  it("leaves out games about to start or hours away, and waits for games it's too early for", () => {
    const soon = ["a", "b", "c"].flatMap((g) => ripe(g, 15));
    const late = ["d", "e", "f"].flatMap((g) => ripe(g, 240));
    assert.equal(bestPage({ index: index([...soon, ...late]), now: NOW }), null);
    const evening = ["g", "h", "i"].flatMap((g) => ripe(g, 120));
    assert.equal(bestPage({ index: index(evening), now: NOW }), null);
    assert.equal(bestPage({ index: index(evening), now: NOW + 45 * MIN })!.from, at(120));
  });

  it("doesn't buy the same lines twice", () => {
    const props = ["a", "b", "c"].flatMap((g) => [...ripe(g, 60, "Points"), ...ripe(g, 60, "Rebounds")]);
    const first = bestPage({ index: index(props), now: NOW })!;
    const second = bestPage({ index: index(props), now: NOW, bought: [first] })!;
    assert.deepEqual([first.stat, second.stat].sort(), ["Points", "Rebounds"]);
    assert.equal(bestPage({ index: index(props), now: NOW, bought: [first, second] }), null);
  });

  it("learns which stats hold good picks", () => {
    const props = ["a", "b", "c"].flatMap((g) => [...ripe(g, 60, "Points"), ...ripe(g, 60, "Rebounds")]);
    const scores = (stat: string, lines = 180) => new Map([[`NBA|${stat}`, { expected: 8, found: 1, lines }]]);
    assert.equal(bestPage({ index: index(props), now: NOW, scores: scores("Points") })!.stat, "Rebounds");
    assert.equal(bestPage({ index: index(props), now: NOW, scores: scores("Rebounds") })!.stat, "Points");
  });

  it("goes by every page's record for a stat it hasn't bought, and keeps buying when pages hold less than promised", () => {
    const props = ["a", "b", "c"].flatMap((g) => ripe(g, 60, "Points"));
    const worth = (scores: [string, { expected: number; found: number; lines: number }][]) => bestPage({ index: index(props), now: NOW, scores: new Map(scores) })?.worth ?? 0;
    const poor = { expected: 10, found: 2, lines: 270 };
    assert.ok(worth([["NBA|Rebounds", poor]]) < worth([]));
    assert.ok(worth([["NBA|Rebounds", { ...poor, found: 9 }]]) > worth([]));
    // Two weeks of one good pick for every five promised.
    assert.ok(worth([["NBA|Points", { expected: 70, found: 14, lines: 1900 }], ["NBA|Rebounds", { expected: 70, found: 14, lines: 1900 }]]) > 0.3);
    // Stats that came back empty say nothing about the others.
    assert.equal(worth([["NBA|Steals", { expected: 5, found: 0, lines: 0 }]]), worth([]));
  });

  it("doesn't pay again for a stat that only ever came back empty", () => {
    const props = ["a", "b", "c", "d"].flatMap((g) => ripe(g, 60, "Points"));
    assert.equal(bestPage({ index: index(props), now: NOW })!.stat, "Points");
    assert.equal(bestPage({ index: index(props), now: NOW, scores: new Map([["NBA|Points", { expected: 2, found: 0, lines: 0 }]]) }), null);
  });

  it("doesn't count on more than one page holds", () => {
    const games = ["a", "b", "c", "d", "e", "f"];
    const small = bestPage({ index: index(games.flatMap((g) => ripe(g, 60))), now: NOW })!;
    const big = bestPage({ index: index(games.flatMap((g) => [...ripe(g, 60), ...Array.from({ length: 22 }, () => prop(g, 60, 0.5))])), now: NOW })!;
    assert.ok(big.worth < small.worth);
    assert.equal(big.lines, 100);
  });
});

describe("before games: what it may spend", () => {
  const base = { now: NOW, cap: 3, spent: 0, remaining: 51, reserve: 10, resetsAt: Date.parse("2027-01-01T00:00:00Z"), begun: 1, hold: false } satisfies Allowance & Record<string, unknown>;

  it("spends up to the cap when the month can carry it", () => {
    assert.equal(pagesLeft(base), 3);
    assert.equal(pagesLeft({ ...base, spent: 2, remaining: 49 }), 1);
    assert.equal(pagesLeft({ ...base, spent: 3, remaining: 48 }), 0);
    assert.equal(pagesLeft({ ...base, cap: 1 }), 1);
    assert.equal(pagesLeft({ ...base, cap: 0 }), 0);
    assert.equal(pagesLeft({ ...base, cap: 9, remaining: 900 }), MAX_CREDITS);
  });

  it("slows down so the credits last, and never touches the reserve", () => {
    assert.equal(pagesLeft({ ...base, remaining: 25 }), 1);
    assert.equal(pagesLeft({ ...base, remaining: 24, spent: 1 }), 0);
    assert.equal(pagesLeft({ ...base, remaining: 10 }), 0);
    assert.equal(pagesLeft({ ...base, remaining: 4 }), 0);
    const last = Date.parse("2027-01-01T02:00:00Z") - 4 * 3600_000;
    assert.equal(pagesLeft({ ...base, now: last, remaining: 12 }), 2);
  });

  it("spends nothing while it doesn't know what's left", () => {
    assert.equal(pagesLeft({ ...base, remaining: null }), 0);
    // No reset date: it goes as if the month had just begun.
    assert.equal(pagesLeft({ ...base, resetsAt: null }), 2);
  });

  it("keeps some for the evening on a day of games from noon on", () => {
    const starts = [60, 60, 60, 245, 260, 500, 530, 560, 590].map((m) => NOW + m * MIN);
    const begun = shareBegun(starts, NOW);
    assert.equal(begun, 3 / 9);
    assert.equal(pagesLeft({ ...base, begun }), 1);
    assert.equal(pagesLeft({ ...base, begun: shareBegun(starts, NOW + 450 * MIN), spent: 1, remaining: 50 }), 2);
    assert.equal(shareBegun([], NOW), 0);
  });

  it("keeps one to read an entry's numbers again, unless it's the only one", () => {
    const held = { ...base, hold: true };
    assert.equal(pagesLeft(held), 2);
    assert.equal(pagesLeft({ ...held, spent: 2, remaining: 49 }), 0);
    assert.equal(pagesLeft({ ...held, cap: 2 }), 1);
    assert.equal(pagesLeft({ ...held, cap: 1 }), 1);
    // The afternoon's share of the day is two.
    assert.equal(pagesLeft({ ...held, begun: 0.6 }), 1);
  });

  it("has a credit for reading numbers again until the day's are used, whatever the hour", () => {
    assert.equal(canReread({ ...base, spent: 2, remaining: 49 }), true);
    assert.equal(canReread({ ...base, spent: 3, remaining: 48 }), false);
    assert.equal(canReread({ ...base, cap: 0 }), false);
    assert.equal(canReread({ ...base, remaining: 10 }), false);
    assert.equal(canReread({ ...base, remaining: null }), false);
  });
});

describe("before games: how it went", () => {
  const pick = (id: string, result?: NightPick["result"]): NightPick => ({
    id, league: "NBA", player: id, team: "DET", opponent: "PHX", stat: "Points", line: 20.5, side: "under", startsAt: at(0), chance: 0.56, at: at(-60), result,
  });
  const night = (over: Partial<Night>): Night => ({ day: "2026-12-16", looks: 5, lookedAt: at(0), checked: 250, spent: 3, pages: [], picks: [], entry: null, ...over });
  const entry = (...picks: string[]) => ({ at: at(-60), entry: `power-${picks.length}`, picks, pAll: 0.18, needs: 5.7 });

  it("scores the good picks and the entries apart", () => {
    const r = pregameRecord([
      night({ picks: [pick("a", "hit"), pick("b", "hit"), pick("c", "hit")], entry: entry("a", "b", "c") }),
      night({ picks: [pick("a", "hit"), pick("b", "miss"), pick("c")], entry: entry("a", "b", "c") }),
      // Not over yet, and one that tied: neither says whether the entry would have hit.
      night({ picks: [pick("a", "hit"), pick("b")], entry: entry("a", "b") }),
      night({ picks: [pick("a", "hit"), pick("b", "push")], entry: entry("a", "b") }),
      night({}),
    ]);
    assert.deepEqual([r.nights, r.entries, r.scored, r.hit], [5, 4, 2, 1]);
    assert.deepEqual([r.picks.graded, r.picks.hits], [7, 6]);
    assert.ok(Math.abs(r.picks.expected - 7 * 0.56) < 1e-9);
  });

  it("adds up a stat's pages", () => {
    const page = (stat: string, expected: number, found: number) => ({ league: "NBA", stat, from: at(0), to: at(60), at: at(-60), lines: 90, expected, found });
    const s = statScores([night({ pages: [page("Points", 2, 0), page("Rebounds", 2, 3)] }), night({ pages: [page("Points", 1.5, 1)] })]);
    assert.deepEqual(s.get("NBA|Points"), { expected: 3.5, found: 1, lines: 180 });
    assert.deepEqual(s.get("NBA|Rebounds"), { expected: 2, found: 3, lines: 90 });
  });
});
