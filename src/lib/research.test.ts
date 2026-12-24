import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  blendChance,
  canonTeam,
  parseStatCell,
  forSide,
  normalizeGamelog,
  recentRate,
  researchLine,
  researchNotes,
  sharePart,
  statValue,
  supportedStat,
  type GameLogEntry,
} from "@/lib/research";

const close = (a: number | null, b: number, tol = 1e-9) => assert.ok(a != null && Math.abs(a - b) <= tol, `${a} != ${b}`);

/** Newest first: points, rebounds, assists, minutes. */
function nba(i: number, season: string, opp: string, pts: number, reb = 5, ast = 3, min = 30): GameLogEntry {
  return {
    date: new Date(Date.parse("2026-12-10T00:00:00Z") - i * 2 * 86_400_000).toISOString(),
    season,
    postseason: false,
    opp,
    home: i % 2 === 0,
    stats: { points: pts, totalRebounds: reb, assists: ast, steals: 1, blocks: 0, turnovers: 2, minutes: min, threePointFieldGoalsMade: 2, fieldGoalsMade: 6 },
  };
}

describe("parsing and stats", () => {
  it("reads ESPN cells", () => {
    assert.deepEqual(parseStatCell("fieldGoalsMade-fieldGoalsAttempted", "3-10"), { fieldGoalsMade: 3, fieldGoalsAttempted: 10 });
    assert.deepEqual(parseStatCell("points", "29"), { points: 29 });
    close(parseStatCell("timeOnIcePerGame", "18:30").timeOnIcePerGame!, 18.5);
    assert.deepEqual(parseStatCell("receivingYards", "-"), {});
    assert.deepEqual(parseStatCell("passingYards", "1,024"), { passingYards: 1024 });
  });

  it("maps PrizePicks stats, combos and fantasy", () => {
    const e = nba(0, "2026-27", "MIL", 20, 10, 5);
    assert.equal(statValue("NBA", "Pts+Rebs+Asts", e), 35);
    assert.equal(statValue("NBA", "Rebs+Asts", e), 15);
    assert.equal(statValue("NBA", "3-PT Made", e), 2);
    assert.equal(statValue("NBA", "Two Pointers Made", e), 4);
    assert.equal(statValue("NBA", "Double-Double", e), 1);
    close(statValue("NBA", "Fantasy Score", e), 20 + 12 + 7.5 + 3 - 2);
    assert.equal(supportedStat("NBA", "Offensive Rebounds"), false);
    // A receiver's log has no rushing columns: the sum still works, the single stat doesn't.
    const wr = { stats: { receivingYards: 64, receptions: 5 } };
    assert.equal(statValue("NFL", "Rush+Rec Yds", wr), 64);
    assert.equal(statValue("NFL", "Rush Yards", wr), null);
    assert.equal(statValue("NHL", "Power Play Points", { stats: { powerPlayGoals: 1, powerPlayAssists: 1 } }), 2);
  });

  it("matches ESPN and PrizePicks team codes", () => {
    assert.equal(canonTeam("NBA", "WSH"), canonTeam("NBA", "WAS"));
    assert.equal(canonTeam("NBA", "GS"), "GSW");
    assert.equal(canonTeam("NFL", "LAR"), "LA");
    assert.equal(canonTeam("NHL", "UTAH"), canonTeam("NHL", "UTA"));
    assert.equal(canonTeam("NHL", "WSH"), "WSH");
  });
});

describe("stats that count some of the same things", () => {
  it("knows a sum from its parts, and one sum from another", () => {
    const pairs: [string, string, string, boolean][] = [
      ["NBA", "Rebs+Asts", "Rebounds", true],
      ["NBA", "Pts+Rebs+Asts", "Rebs+Asts", true],
      ["NBA", "Pts+Asts", "Pts+Rebs", true],
      ["NBA", "Rebs+Asts", "Points", false],
      ["NBA", "Blks+Stls", "Blocks", true],
      ["NBA", "Points", "3-PT Made", false],
      ["NFL", "Rush+Rec Yds", "Rush Yards", true],
      ["CFB", "Pass+Rush Yds", "Receiving Yards", false],
      ["NHL", "Points", "Assists", true],
      ["NBA", "Points", "Assists", false],
      ["TENNIS", "Total Games", "Total Games", true],
    ];
    for (const [league, a, b, share] of pairs) assert.deepEqual([sharePart(league, a, b), sharePart(league, b, a)], [share, share], `${league}: ${a}, ${b}`);
  });
});

describe("ESPN game logs", () => {
  const log = {
    names: ["minutes", "points"],
    events: {
      a: { atVs: "vs", gameDate: "2026-02-20T00:30:00.000+00:00", gameResult: "W", homeTeamId: "28", awayTeamId: "2", opponent: { abbreviation: "BOS" }, eventNote: "NBA Cup - Group Play" },
      b: { atVs: "@", gameDate: "2026-02-15T23:25:00.000+00:00", gameResult: "W", homeTeamId: "1", awayTeamId: "2", opponent: { abbreviation: "STRIPES" }, eventNote: "NBA All-Star - Round Robin" },
      c: { atVs: "@", gameDate: "2026-02-11T00:30:00.000+00:00", gameResult: "L", homeTeamId: "9", awayTeamId: "28", opponent: { abbreviation: "GS" } },
      d: { atVs: "vs", gameDate: "2025-10-10T00:30:00.000+00:00", gameResult: "L", homeTeamId: "28", awayTeamId: "9", opponent: { abbreviation: "GS" } },
      e: { atVs: "@", gameDate: "2026-04-20T00:30:00.000+00:00", gameResult: "L", homeTeamId: "9", awayTeamId: "28", opponent: { abbreviation: "NY" }, eventNote: "East 1st Round - Game 1" },
    },
    seasonTypes: [
      { displayName: "2025-26 Postseason", categories: [{ events: [{ eventId: "e", stats: ["38", "31"] }] }] },
      { displayName: "2025-26 Regular Season", categories: [{ events: [{ eventId: "a", stats: ["34", "25"] }, { eventId: "b", stats: ["6", "4"] }, { eventId: "c", stats: ["33", "20"] }] }] },
      { displayName: "2025-26 Preseason", categories: [{ events: [{ eventId: "d", stats: ["15", "8"] }] }] },
    ],
  };

  it("keeps the games that count: no preseason, no All-Star game", () => {
    const games = normalizeGamelog("NBA", log);
    assert.deepEqual(games.map((g) => [g.gameId, g.opp, g.home, g.postseason, g.stats.points]), [
      ["e", "NYK", false, true, 31],
      ["a", "BOS", true, false, 25],
      ["c", "GSW", false, false, 20],
    ]);
    assert.deepEqual([...new Set(games.map((g) => g.season))], ["2025-26"]);
  });

  it("leaves out games played for a country", () => {
    const nhl = { ...log, names: ["goals"], events: { x: { gameDate: "2025-02-15T18:00:00Z", opponent: { abbreviation: "SWE" }, eventNote: "4 Nations Face-Off - Round Robin" }, y: { gameDate: "2025-02-22T18:00:00Z", opponent: { abbreviation: "BOS" }, eventNote: "Discover NHL Winter Classic" } }, seasonTypes: [{ displayName: "2024-25 Regular Season", categories: [{ events: [{ eventId: "x", stats: ["1"] }, { eventId: "y", stats: ["0"] }] }] }] };
    assert.deepEqual(normalizeGamelog("NHL", nhl).map((g) => g.gameId), ["y"]);
  });
});

describe("line research", () => {
  // This season: 10 games, points 14,12,9,15,11,8,13,10,16,7 (newest first). Last season: 20 games at 9 points.
  const pts = [14, 12, 9, 15, 11, 8, 13, 10, 16, 7];
  const logs: GameLogEntry[] = [
    ...pts.map((p, i) => nba(i, "2026-27", i === 2 || i === 6 ? "MIL" : "BOS", p, 5, 3, i < 5 ? 36 : 28)),
    ...Array.from({ length: 20 }, (_, j) => nba(10 + j, "2025-26", j < 2 ? "MIL" : "CHA", 9)),
  ];
  const r = researchLine("NBA", "Points", 10.5, logs, "MIL", "2026-12-11T00:00:00Z");

  it("counts hits by window, season and opponent", () => {
    assert.equal(r.games, 30);
    assert.deepEqual(r.last10.slice(0, 4), ["hit", "hit", "miss", "hit"]);
    assert.equal(r.thisSeason.label, "2026-27");
    assert.equal(r.thisSeason.hits, 6);
    assert.equal(r.lastSeason.hits, 0);
    assert.equal(r.twoSeasons.n, 30);
    // vs MIL: 9 and 13 this season, 9 and 9 last season.
    assert.equal(r.h2h.n, 4);
    assert.equal(r.h2h.hits, 1);
    assert.deepEqual(r.h2h.values, [9, 13, 9, 9]);
    close(r.avg.last10, 11.5);
    assert.deepEqual(r.streak, { mark: "hit", length: 2 });
    assert.equal(r.restDays, 1);
    close(r.minutes.last5, 36);
    close(r.minutes.season, 32);
  });

  it("counts rest by the calendar, not the hours", () => {
    const last = (date: string, startsAt: string) => researchLine("NBA", "Points", 10.5, [{ ...logs[0]!, date }], null, startsAt);
    // 9 PM Monday, then 6 PM Wednesday: 45 hours apart, with Tuesday off in between.
    const off = last("2026-12-15T02:00:00Z", "2026-12-16T23:00:00Z");
    assert.equal(off.restDays, 2);
    assert.ok(!researchNotes(off, 10.5, null, "Minutes").bad.includes("Second game in two days"));
    // 6 PM Tuesday, then 9:30 PM Wednesday: 27 hours, and back-to-back nights.
    const tired = last("2026-12-15T23:00:00Z", "2026-12-17T02:30:00Z");
    assert.equal(tired.restDays, 1);
    assert.ok(researchNotes(tired, 10.5, null, "Minutes").bad.includes("Second game in two days"));
  });

  it("never counts the game a line is for, or a later one", () => {
    const tonight = { ...logs[0]!, date: "2026-12-11T00:00:00Z", stats: { points: 50, minutes: 30 } };
    const before = researchLine("NBA", "Points", 10.5, [tonight, ...logs], "MIL", "2026-12-11T00:00:00Z");
    assert.deepEqual(before.last10Values, r.last10Values);
    assert.equal(before.games, 30);
    assert.equal(before.restDays, 1);
    // Without a start time everything counts.
    assert.equal(researchLine("NBA", "Points", 10.5, [tonight, ...logs], "MIL", null).games, 31);
  });

  it("weights recent games more and shrinks small samples", () => {
    // Recent games mostly hit, old ones all miss: the estimate sits between the
    // two-season rate (20%) and this season's (60%).
    assert.ok(r.history! > r.twoSeasons.rate! && r.history! < r.thisSeason.rate!);
    const tiny = researchLine("NBA", "Points", 10.5, logs.slice(0, 2), null, null);
    // Two hits out of two isn't 100%.
    assert.ok(tiny.history! < 0.8 && tiny.history! > 0.5);
    assert.equal(tiny.h2h.n, 0);
    const none = researchLine("NBA", "Offensive Rebounds", 2.5, logs, null, null);
    assert.equal(none.supported, false);
    assert.equal(none.history, null);
  });

  it("whole-number lines push", () => {
    const p = researchLine("NBA", "Points", 9, logs, null, null);
    assert.equal(p.lastSeason.pushes, 20);
    assert.equal(p.lastSeason.rate, null);
    // 14, 12, 9, 15, 11, 8, 13, 10, 16, 7 against 9: the 9 is a tie, not a miss.
    assert.deepEqual(recentRate(p.last10), { hits: 7, decided: 9, ties: 1 });
    assert.ok(researchNotes(p, 9, null, "Minutes").good.includes("Cleared 9 in 7 of the last 10, tied it in 1"));
    // Too few games with a result says nothing either way.
    const flat = researchLine("NBA", "Points", 9, logs.slice(6), null, null);
    assert.deepEqual(recentRate(flat.last10), { hits: 3, decided: 4, ties: 6 });
    assert.ok(![...researchNotes(flat, 9, null, "Minutes").good, ...researchNotes(flat, 9, null, "Minutes").bad].some((s) => s.startsWith("Cleared")));
  });

  it("blends with the market, leaning on the market", () => {
    assert.equal(blendChance(null, 0.6, 30), 0.6);
    assert.equal(blendChance(0.55, null, 0), 0.55);
    const b = blendChance(0.5, 0.8, 40)!;
    assert.ok(b > 0.5 && b < 0.65);
    // Thin history moves it less.
    assert.ok(blendChance(0.5, 0.8, 5)! < b);
  });

  it("explains itself", () => {
    const notes = researchNotes(r, 10.5, 0.7, "Minutes");
    assert.ok(notes.good.some((s) => s.startsWith("Minutes up")));
    assert.ok(notes.bad.some((s) => s.includes("vs MIL")));
    assert.ok(notes.bad.includes("Second game in two days"));
  });

  it("scores Less as the mirror of More", () => {
    const u = forSide(r, "under");
    assert.equal(u.thisSeason.hits, 4);
    assert.equal(u.lastSeason.hits, 20);
    assert.equal(u.h2h.hits, 3);
    assert.deepEqual(u.last10.slice(0, 3), ["miss", "miss", "hit"]);
    assert.ok(Math.abs(u.history! + r.history! - 1) < 1e-12);
    const notes = researchNotes(u, 10.5, 0.4, "Minutes", "under");
    assert.ok(notes.good.some((s) => s.includes("under vs MIL")));
    // More minutes hurt a Less pick.
    assert.ok(notes.bad.some((s) => s.startsWith("Minutes up")));
  });
});

describe("home and away", () => {
  // Even games at home (30 points), odd games away (10): a big split.
  const logs = Array.from({ length: 30 }, (_, i) => nba(i, "2026-27", "BOS", i % 2 === 0 ? 30 : 10));

  it("splits two seasons by venue, for either side", () => {
    const r = researchLine("NBA", "Points", 20.5, logs, "BOS", "2026-12-12T00:00:00Z");
    assert.deepEqual([r.venue.home.hits, r.venue.home.n, r.venue.away.hits, r.venue.away.n], [15, 15, 0, 15]);
    close(r.venue.home.avg, 30);
    const under = forSide(r, "under");
    assert.equal(under.venue.away.hits, 15);
  });

  it("mentions tonight's venue only when it stands out", () => {
    const r = researchLine("NBA", "Points", 20.5, logs, "BOS", "2026-12-12T00:00:00Z");
    const away = researchNotes(r, 20.5, 0.5, "Minutes", "over", "away");
    assert.ok(away.bad.some((s) => s.startsWith("On the road: 0 of 15 over")));
    const home = researchNotes(r, 20.5, 0.5, "Minutes", "over", "home");
    assert.ok(home.good.some((s) => s.startsWith("At home: 15 of 15 over")));
    const unknown = researchNotes(r, 20.5, 0.5, "Minutes", "over", null);
    assert.ok(![...unknown.good, ...unknown.bad].some((s) => /At home|On the road/.test(s)));
    // An even split says nothing.
    const flat = researchLine("NBA", "Points", 20.5, logs.map((e, i) => ({ ...e, stats: { ...e.stats, points: i % 4 < 2 ? 30 : 10 } })), null, null);
    assert.ok(![...researchNotes(flat, 20.5, 0.5, "Minutes", "over", "home").good].some((s) => /At home/.test(s)));
  });
});
