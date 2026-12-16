import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hasRecent, recentKey, recentOf, recordAt } from "@/lib/recent";
import type { GameLogEntry } from "@/lib/research";

const game = (date: string, points: number, assists = 0, minutes = 34, season = "2026-27"): GameLogEntry => ({
  date,
  season,
  postseason: false,
  opp: "BOS",
  home: true,
  stats: { points, assists, minutes },
});

/** RJ Barrett's games up to Dec 16, 2026, from ESPN's box scores: points, assists, minutes. */
const BARRETT = [
  game("2026-12-13T23:00:00Z", 16, 5, 29),
  game("2026-12-11T01:00:00Z", 17, 3, 23),
  game("2026-11-18T00:30:00Z", 22, 5, 39),
  game("2026-11-15T23:00:00Z", 14, 6, 37),
  game("2026-11-13T00:00:00Z", 31, 5, 37),
  game("2026-11-12T00:30:00Z", 12, 7, 31),
  game("2026-11-09T23:00:00Z", 19, 2, 36),
  game("2026-11-07T01:00:00Z", 27, 4, 37),
  game("2026-11-05T02:00:00Z", 22, 3, 33),
  game("2026-11-03T03:00:00Z", 26, 3, 37),
  game("2026-11-02T02:30:00Z", 22, 5, 32),
  game("2026-10-30T23:30:00Z", 9, 5, 34),
];
const TONIGHT = "2026-12-17T00:30:00Z";

describe("a player's last games", () => {
  it("counts them from the box scores, newest first", () => {
    const r = recentOf("NBA", "Pts+Asts", BARRETT, TONIGHT)!;
    assert.deepEqual(r.values, [21, 20, 27, 20, 36, 19, 21, 31, 25, 29]);
    assert.equal(r.latest, "2026-12-13T23:00:00Z");
    assert.deepEqual(recordAt(r.values, 19.5), { games: 10, over: 9, under: 1, ties: 0 });
    // The order the games come in doesn't matter.
    assert.deepEqual(recentOf("NBA", "Pts+Asts", [...BARRETT].reverse(), TONIGHT), r);
    // Nor does the spelling of the stat.
    assert.deepEqual(recentOf("NBA", "pts asts", BARRETT, TONIGHT), r);
  });

  it("says when he's only just back, and how much he played before and since", () => {
    const { gap } = recentOf("NBA", "Points", BARRETT, TONIGHT)!;
    assert.deepEqual([gap!.days, gap!.since, gap!.minutes], [23, 2, 26]);
    assert.ok(Math.abs(gap!.before! - 35.3) < 0.01);
    // Five games on, it's old news.
    const since = ["2026-12-16", "2026-12-18", "2026-12-20"].map((d) => game(`${d}T23:00:00Z`, 20));
    assert.equal(recentOf("NBA", "Points", [...since, ...BARRETT], "2026-12-22T23:00:00Z")!.gap, null);
  });

  it("says when tonight would be the first game back", () => {
    const out = recentOf("NBA", "Points", BARRETT.slice(2), TONIGHT)!;
    assert.deepEqual([out.gap!.days, out.gap!.since, out.gap!.minutes], [29, 0, null]);
  });

  it("doesn't call the summer, the All-Star break or a bye an absence", () => {
    const opener = [game("2026-04-12T23:00:00Z", 20, 3, 30, "2025-26")];
    assert.equal(recentOf("NBA", "Points", opener, "2026-10-21T23:00:00Z")!.gap, null);
    // Played into June, so only 115 days off.
    assert.equal(recentOf("NBA", "Points", [game("2026-06-14T23:00:00Z", 20, 3, 30, "2025-26")], "2026-10-07T23:00:00Z")!.gap, null);
    assert.equal(recentOf("NBA", "Points", [game("2026-10-21T23:00:00Z", 20), ...opener], "2026-10-23T23:00:00Z")!.gap, null);
    assert.equal(recentOf("NBA", "Points", [game("2027-02-11T23:00:00Z", 20)], "2027-02-19T23:00:00Z")!.gap, null);
    const nfl = (date: string): GameLogEntry => ({ ...game(date, 0), stats: { receivingYards: 50 } });
    assert.equal(recentOf("NFL", "Receiving Yards", [nfl("2026-11-01T18:00:00Z")], "2026-11-15T18:00:00Z")!.gap, null);
    assert.equal(recentOf("NFL", "Receiving Yards", [nfl("2026-11-01T18:00:00Z")], "2026-11-29T18:00:00Z")!.gap!.days, 28);
  });

  it("leaves out tonight's game once it's in the box scores", () => {
    const after = [game(TONIGHT, 60), ...BARRETT];
    assert.deepEqual(recentOf("NBA", "Points", after, TONIGHT)!.values, recentOf("NBA", "Points", BARRETT, TONIGHT)!.values);
  });

  it("has nothing to say without the stat or any games", () => {
    assert.equal(recentOf("NBA", "Dunks", BARRETT, TONIGHT), null);
    assert.equal(recentOf("NBA", "Points", [], TONIGHT), null);
    assert.equal(hasRecent({ league: "NBA", stat: "Pts+Asts" }), true);
    assert.equal(hasRecent({ league: "NFL", stat: "Punts" }), false);
    assert.equal(hasRecent({ league: "CFB", stat: "Rush Yards" }), false);
  });

  it("calls a game that lands on the number a tie", () => {
    assert.deepEqual(recordAt([5, 6, 4, 5], 5), { games: 4, over: 1, under: 1, ties: 2 });
  });

  it("knows a player and stat under another spelling", () => {
    assert.equal(recentKey({ league: "nba", player: "Nikola Jokić", stat: "Blocks" }), recentKey({ league: "NBA", player: "Nikola Jokic", stat: "Blocked Shots" }));
  });
});
