import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  aboutPlayer,
  buildContext,
  espnDay,
  findGame,
  injuryLevel,
  newsFlags,
  normalizeInjuries,
  normalizeNews,
  normalizeScoreboard,
  type NewsItem,
} from "./context";

const injuriesRaw = {
  injuries: [
    {
      injuries: [
        {
          status: "Out",
          date: "2026-12-14T00:11Z",
          shortComment: "Dort (shoulder) is listed as questionable for Monday's game against the Suns.",
          athlete: { displayName: "Luguentz Dort", position: { abbreviation: "G" }, team: { abbreviation: "ATL" } },
          details: { type: "Shoulder", returnDate: "2026-12-14" },
        },
        {
          status: "Out",
          date: "2026-12-13T20:00Z",
          shortComment: "Johnson (knee) won't play Monday.",
          athlete: { displayName: "Jalen Johnson", team: { abbreviation: "ATL" } },
          details: { type: "Knee" },
        },
        {
          status: "Injured Reserve",
          date: "2026-11-01T20:00Z",
          shortComment: "Out for the season.",
          athlete: { displayName: "Long Gone", team: { abbreviation: "ATL" } },
        },
        {
          status: "Day-To-Day",
          date: "2026-12-13T21:00Z",
          shortComment: "Williams is probable for Monday.",
          athlete: { displayName: "Mark Williams", team: { abbreviation: "PHX" } },
        },
      ],
    },
  ],
};

const boardRaw = {
  events: [
    {
      date: "2026-12-15T02:00Z",
      competitions: [
        {
          neutralSite: false,
          competitors: [
            { homeAway: "home", team: { abbreviation: "PHX" }, records: [{ type: "total", summary: "10-14" }, { type: "home", summary: "6-8" }, { type: "road", summary: "4-6" }] },
            { homeAway: "away", team: { abbreviation: "ATL" }, records: [{ type: "total", summary: "15-9" }, { type: "home", summary: "6-5" }, { type: "road", summary: "9-4" }] },
          ],
        },
      ],
    },
  ],
};

describe("game context", () => {
  it("reads the next-game note over the status word", () => {
    assert.equal(injuryLevel("Out", "Dort (shoulder) is listed as questionable for Monday's game"), "questionable");
    assert.equal(injuryLevel("Day-To-Day", "Irving (thumb) is doubtful for Monday's game"), "doubtful");
    assert.equal(injuryLevel("Day-To-Day", "Smith won't play Tuesday."), "out");
    assert.equal(injuryLevel("Injured Reserve", "Anything"), "ir");
    assert.equal(injuryLevel("Active", "Posted four catches for 59 yards."), "active");
    assert.equal(injuryLevel("Day-To-Day", null), "day-to-day");
  });

  it("finds the game, the venue and both teams' records", () => {
    const games = normalizeScoreboard("NBA", boardRaw);
    assert.equal(games.length, 1);
    assert.equal(findGame(games, "ATL", "2026-12-15T02:00:00Z")?.home, "PHX");
    assert.equal(findGame(games, "ATL", "2026-12-17T02:00:00Z"), null, "a game two days off is another game");
    assert.equal(espnDay("2026-12-15T02:00:00Z"), "20261214", "a 9 PM Eastern game is on the Eastern date");
  });

  it("builds one player's context: own listing, who's out, venue and records", () => {
    const injuries = normalizeInjuries("NBA", injuriesRaw);
    const games = normalizeScoreboard("NBA", boardRaw);
    const c = buildContext(
      { league: "NBA", player: "Luguentz Dort", team: "ATL", opponent: "PHX", startsAt: "2026-12-15T02:00:00Z" },
      { injuries, injuriesAt: "2026-12-14T04:00:00Z", games, gamesAt: "2026-12-14T04:00:00Z", news: [], newsAt: null },
    );
    assert.equal(c.injury?.level, "questionable");
    assert.equal(c.venue, "away");
    assert.equal(c.teamRecord?.road, "9-4");
    assert.equal(c.oppRecord?.home, "6-8");
    assert.deepEqual(c.teammatesOut.map((i) => i.player), ["Jalen Johnson"], "injured reserve and the player are left out");
    assert.deepEqual(c.opponentsOut, [], "probable isn't missing");
  });

  it("keeps the player's own news, flags what to check, and says when the report is missing", () => {
    const now = Date.parse("2026-12-14T05:00:00Z");
    const news = normalizeNews(
      {
        feed: [
          { headline: "Dort suspended one game for flagrant foul", published: "2026-12-13T20:00Z", type: "Rotowire" },
          { headline: "Rest-of-season rankings: who rises", published: "2026-12-13T19:00Z", type: "Story" },
          { headline: "Hawks vs. Suns: Game Highlights", published: "2026-12-13T18:00Z", type: "Media" },
          { headline: "Old note", published: "2026-11-01T18:00Z", type: "Rotowire" },
        ],
      },
      now,
    );
    assert.equal(news.length, 3, "a note older than a week is dropped");
    const mine: NewsItem[] = aboutPlayer(news, "Luguentz Dort");
    assert.deepEqual(mine.map((n) => n.headline), ["Dort suspended one game for flagrant foul"]);
    assert.deepEqual(newsFlags(mine.map((n) => n.headline)), ["suspension"]);
    assert.deepEqual(newsFlags(["Doncic (calf) to miss game", "Coach praises his influence on the bench"]), []);
    const c = buildContext(
      { league: "NBA", player: "Luguentz Dort", team: "ATL", opponent: null, startsAt: null },
      { injuries: null, injuriesAt: null, games: null, gamesAt: null, news, newsAt: null },
    );
    assert.equal(c.injury, null);
    assert.equal(c.asOf.injuries, null, "unknown, not 'not injured'");
    assert.deepEqual(c.flags, ["suspension"]);
  });
});
