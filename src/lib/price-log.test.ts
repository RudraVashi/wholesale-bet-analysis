import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AppLine } from "@/lib/apps";
import { withOwnReads, type SavedLeague } from "@/lib/propline";
import { fromSpare, logName, packApps, packLines, readLogName, unpackApps, unpackLines } from "@/lib/price-log";

const AT = "2026-12-24T01:33:12.345Z";
/** The same moment, to the second. */
const whole = (iso: string) => `${iso.slice(0, 19)}.000Z`;

const LEAGUE: SavedLeague = {
  feed: {
    source: "propline",
    league: "NBA",
    fetchedAt: "2026-12-24T01:33:00.000Z",
    games: [{ id: "101", startsAt: "2026-12-24T02:00:00.000Z", readAt: "2026-12-24T01:33:00.000Z" }],
    props: [
      {
        league: "NBA",
        player: "Test Player",
        stat: "points",
        startsAt: "2026-12-24T02:00:00.000Z",
        game: "101",
        team: "BOS",
        opponent: "NYK",
        prices: [
          { book: "fanduel", line: 20.5, over: 1.877, under: 1.952, changedAt: "2026-12-24T01:20:00.000Z", seenAt: "2026-12-24T01:32:41.000Z" },
          { book: "draftkings", line: 21.5, over: 2.05, under: 1.769, changedAt: null, seenAt: "2026-12-24T01:32:58.000Z" },
        ],
      },
      { league: "NBA", player: "Nobody's Side", stat: "rebounds", startsAt: "2026-12-24T02:00:00.000Z", game: "101", prices: [{ book: "bovada", line: 5.5, over: 1.9, under: 1.9, changedAt: null }], fetchedAt: "2026-12-24T01:33:12.000Z", source: "parlay" },
    ],
  },
  board: {
    at: "2026-12-24T01:32:50.000Z",
    whole: true,
    offers: [
      { id: "9", league: "NBA", player: "Test Player", stat: "Points", line: 21, sides: ["over", "under"], startsAt: "2026-12-24T02:00:00.000Z", game: "101", since: "2026-12-24T00:10:00.000Z", team: "BOS", opponent: "NYK", teams: ["NYK", "BOS"] },
      { id: "", league: "NBA", player: "Nobody's Side", stat: "Dunks", line: 0.5, sides: ["over"], startsAt: "2026-12-24T02:00:00.000Z", game: "101", teams: ["NYK", "BOS"], unpriced: true, at: "2026-12-24T01:33:10.000Z" },
    ],
    promos: [{ id: "10", league: "NBA", player: "Test Player", stat: "Points", line: 17, sides: ["over"], startsAt: "2026-12-24T02:00:00.000Z", game: "101", teams: ["NYK", "BOS"], from: null }],
  },
};

describe("The price log", () => {
  it("gives back a league's prices and board as they were", () => {
    const packed = JSON.parse(JSON.stringify(packLines("NBA", LEAGUE, AT)));
    assert.deepEqual(unpackLines(packed), LEAGUE);
  });

  it("keeps a moment to the second, and a price without one without it", () => {
    const own = structuredClone(LEAGUE);
    own.feed!.props[0]!.prices[0]!.seenAt = "2026-12-24T01:32:41.913Z";
    const back = unpackLines(packLines("NBA", own, AT));
    assert.equal(back.feed!.props[0]!.prices[0]!.seenAt, whole("2026-12-24T01:32:41.913Z"));
    assert.equal("seenAt" in back.feed!.props[1]!.prices[0]!, false);
  });

  it("says when a league has no prices, no board or no discounts, without making any up", () => {
    assert.deepEqual(unpackLines(packLines("NFL", { feed: undefined, board: undefined }, AT)), { feed: undefined, board: undefined });
    const { promos, ...board } = LEAGUE.board!;
    assert.equal(promos!.length, 1);
    assert.deepEqual(unpackLines(packLines("NBA", { feed: undefined, board }, AT)).board, board);
  });

  it("gives back the other apps' lines without the apps' own ids", () => {
    const lines: AppLine[] = [
      { app: "underdog", league: "NBA", player: "Luguentz Dort", as: "Lu Dort", who: "nba:1", team: "OKC", opponent: "NOP", stat: "Points", line: 8.5, startsAt: "2026-12-24T02:00:00.000Z", over: { pays: 1.8, times: 0.95, id: "abc" }, under: { pays: 1.9, times: 1 }, seenAt: "2026-12-24T01:32:00.000Z", since: "2026-12-23T20:00:00.000Z" },
      { app: "sleeper", league: "NBA", player: "Nobody's Side", game: { id: "101", teams: ["NYK", "BOS"] }, stat: "Points", line: 8.5, startsAt: "2026-12-24T02:00:00.000Z", under: { pays: 1.7 }, seenAt: "2026-12-24T01:32:00.000Z" },
    ];
    const back = unpackApps(JSON.parse(JSON.stringify(packApps("NBA", { at: "2026-12-24T01:33:00.000Z", lines }, AT))));
    assert.deepEqual(back, { at: "2026-12-24T01:33:00.000Z", lines: [{ ...lines[0]!, over: { pays: 1.8, times: 0.95 } }, lines[1]] });
  });

  it("knows a league with the spare's prices in it", () => {
    assert.equal(fromSpare(LEAGUE), true);
    assert.equal(fromSpare({ feed: { ...LEAGUE.feed!, props: LEAGUE.feed!.props.slice(0, 1) }, board: undefined }), false);
    assert.equal(fromSpare({ feed: undefined, board: LEAGUE.board }), false);
    // A game it had only PrizePicks' numbers for, and the same one once PropLine has read it.
    const game = (source?: "parlay") => ({ id: "g9", startsAt: "2026-12-24T03:00:00.000Z", props: [], boardAt: AT, promos: [], apps: [], offers: [{ ...LEAGUE.board!.offers[0]!, game: "g9" }], ...(source ? { source } : {}) });
    const own = { feed: { ...LEAGUE.feed!, props: LEAGUE.feed!.props.slice(0, 1) }, board: undefined };
    const spare = withOwnReads(own, "NBA", [{ id: "g9", game: game("parlay") }], AT);
    assert.equal(fromSpare(spare), true);
    assert.equal(fromSpare(withOwnReads(spare, "NBA", [{ id: "g9", game: game() }], "2026-12-24T01:40:00.000Z")), false);
  });

  it("names its files so they sort by time and say what's in them", () => {
    const file = { at: Date.parse(AT), league: "NBA", kind: "lines", spare: true } as const;
    assert.equal(logName(file), "2026-12-24T01-33-12-345Z_NBA_lines+spare.json.br");
    assert.deepEqual(readLogName(logName(file)), file);
    assert.deepEqual(readLogName(logName({ ...file, spare: false, kind: "rules" })), { ...file, spare: false, kind: "rules" });
    assert.equal(readLogName("notes.txt"), null);
  });
});
