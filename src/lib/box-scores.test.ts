import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { boxStat, normalizeBox, outcomeOf, type BoxLeague, type BoxScore } from "@/lib/box-scores";

/** ESPN's page for one game, as far as it's read: parts are [name, keys, [player, numbers][]] per team. */
type Part = [string | null, string, [string, string | null][]];
const page = (home: string, away: string, teams: Record<string, Part[]>, { final = true, start = "2026-12-26T00:30Z" } = {}) => ({
  header: { id: `${away}@${home}`, competitions: [{ date: start, status: { type: { completed: final } }, competitors: [{ homeAway: "home", team: { abbreviation: home } }, { homeAway: "away", team: { abbreviation: away } }] }] },
  boxscore: {
    players: Object.entries(teams).map(([abbreviation, parts]) => ({
      team: { abbreviation },
      statistics: parts.map(([name, keys, athletes]) => ({
        name,
        keys: keys.split(" "),
        athletes: athletes.map(([displayName, stats]) => ({ didNotPlay: stats == null, athlete: { id: displayName.toLowerCase().replaceAll(" ", "-"), displayName }, stats: stats?.split(" ") ?? [] })),
      })),
    })),
  },
});
const read = (league: BoxLeague, raw: unknown): BoxScore => {
  const box = normalizeBox(league, raw);
  assert.ok(box);
  return box;
};

const NBA_KEYS = "minutes points fieldGoalsMade-fieldGoalsAttempted threePointFieldGoalsMade-threePointFieldGoalsAttempted freeThrowsMade-freeThrowsAttempted rebounds assists turnovers steals blocks offensiveRebounds defensiveRebounds fouls plusMinus";
const NHL_KEYS = "blockedShots hits timeOnIce goals assists shotsTotal faceoffsWon";
const NBA = read(
  "NBA",
  page("NY", "BOS", {
    BOS: [[null, NBA_KEYS, [["José Example Jr.", "31 22 8-17 3-9 3-4 7 5 2 1 0 2 5 3 -4"], ["Bench Warmer", null]]]],
    NY: [[null, NBA_KEYS, [["Tall Center", "28 11 5-8 0-0 1-2 12 1 1 0 3 4 8 2 +6"]]]],
  }),
);

describe("a game's box score", () => {
  const at = (player: string, stat: string, more: Partial<{ team: string; opponent: string; startsAt: string }> = {}) => ({ player, stat, team: "BOS", opponent: "NYK", startsAt: "2026-12-26T00:30:00.000Z", ...more });

  it("has every basketball stat the desk judges, added up from the parts", () => {
    const got = (stat: string) => outcomeOf(at("Jose Example", stat), [NBA]);
    assert.deepEqual([got("Points"), got("Rebounds"), got("Pts+Rebs+Asts"), got("3-PT Made"), got("Blks+Stls"), got("Turnovers")], [22, 7, 34, 3, 1, 2].map((actual) => ({ actual })));
    assert.deepEqual([got("Offensive Rebounds"), got("Defensive Rebounds")], [{ actual: 2 }, { actual: 5 }]);
    // 22 points, 7 rebounds at 1.2, 5 assists at 1.5, a steal at 3, less 2 turnovers.
    assert.deepEqual(got("Fantasy Score"), { actual: 22 + 8.4 + 7.5 + 3 - 2 });
    assert.deepEqual(got("Dunks"), { unknown: "no such stat" }, "what the page doesn't say isn't guessed");
  });

  it("tells a player who sat out from one it can't find", () => {
    assert.deepEqual(outcomeOf(at("Bench Warmer", "Points"), [NBA]), { out: true });
    assert.deepEqual(outcomeOf(at("Not On The Page", "Points"), [NBA]), { out: true }, "everyone who dressed is on a basketball page");
    assert.deepEqual(outcomeOf(at("Jose Example", "Points", { startsAt: "2026-12-27T00:30:00.000Z" }), [NBA]), { unknown: "no game" }, "another day's game isn't this one");
    const live = read("NBA", page("NY", "BOS", { BOS: [[null, NBA_KEYS, [["José Example Jr.", "12 9 3-6 1-3 2-2 2 1 0 0 0 0 2 1 +2"]]]] }, { final: false }));
    assert.deepEqual([outcomeOf(at("Jose Example", "Points"), [live]), outcomeOf(at("Bench Warmer", "Points"), [live])], [{ unknown: "not over" }, { unknown: "not over" }]);
  });

  it("adds goals and assists up in hockey", () => {
    const box = read("NHL", page("DAL", "STL", { STL: [["forwards", NHL_KEYS, [["Quick Winger", "1 3 18:20 2 1 5 0"]]]], DAL: [["defenses", NHL_KEYS, [["Slow Defender", "4 2 22:01 0 0 1 0"]]]] }));
    const got = (player: string, stat: string) => outcomeOf({ player, stat, team: "STL", opponent: "DAL", startsAt: "2026-12-26T00:30:00.000Z" }, [box]);
    assert.deepEqual([got("Quick Winger", "Points"), got("Quick Winger", "Shots On Goal"), got("Quick Winger", "Hits")], [{ actual: 3 }, { actual: 5 }, { actual: 3 }]);
  });

  it("takes a football player's missing parts for zeros, and someone with no numbers at all for a question", () => {
    const box = read(
      "NFL",
      page("KC", "MIA", {
        MIA: [
          ["passing", "completions/passingAttempts passingYards passingTouchdowns interceptions", [["Strong Arm", "19/31 245 2 1"]]],
          ["rushing", "rushingAttempts rushingYards rushingTouchdowns longRushing", [["Strong Arm", "5 38 1 17"]]],
          ["interceptions", "interceptions interceptionYards interceptionTouchdowns", [["Ball Hawk", "2 14 0"]]],
        ],
      }),
    );
    const got = (player: string, stat: string) => outcomeOf({ player, stat, team: "MIA", opponent: "KC", startsAt: "2026-12-26T00:30:00.000Z" }, [box]);
    assert.deepEqual([got("Strong Arm", "Pass Yards"), got("Strong Arm", "Pass+Rush Yds"), got("Strong Arm", "INT"), got("Strong Arm", "Receptions")], [245, 283, 1, 0].map((actual) => ({ actual })));
    assert.equal(boxStat("NFL", "Pass Attempts", box.players[0]!), 31);
    assert.deepEqual(got("Ball Hawk", "INT"), { unknown: "not listed" }, "a defender's interceptions aren't a passer's");
    assert.deepEqual(got("Third String", "Receiving Yards"), { unknown: "not listed" });
  });

  it("finds a player by name when a source calls the team something else, and never picks between two", () => {
    assert.deepEqual(outcomeOf(at("Jose Example", "Points", { team: "???", opponent: "" }), [NBA]), { actual: 22 });
    const twin = read("NBA", page("UTAH", "DEN", { DEN: [[null, NBA_KEYS, [["Jose Example", "20 4 2-5 0-1 0-0 3 2 1 0 0 1 2 1 0"]]]] }));
    assert.deepEqual(outcomeOf(at("Jose Example", "Points"), [NBA, twin]), { actual: 22 }, "the one on the player's team");
    assert.deepEqual(outcomeOf(at("Jose Example", "Points", { team: "???", opponent: "" }), [NBA, twin]), { unknown: "not listed" }, "and nobody where the team doesn't say");
    assert.deepEqual(outcomeOf(at("Somebody Else", "Points", { team: "LAL", opponent: "GSW" }), [NBA, twin]), { unknown: "no game" }, "their game isn't among these");
  });

  it("isn't made from a page that isn't one", () => {
    for (const raw of [null, {}, { header: { id: "1" } }, { code: 404 }]) assert.equal(normalizeBox("NBA", raw), null);
  });
});
