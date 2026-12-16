import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  availabilityFinder,
  availabilityReport,
  backBy,
  leftOutNote,
  listingMeans,
  mayNotPlay,
  oldReport,
  sitLabel,
  sitSentence,
  startingGoalies,
  surelyOut,
  withAvailability,
  type AvailabilityReport,
} from "@/lib/availability";
import { normalizeScoreboard, type InjuryLevel, type InjuryNote } from "@/lib/context";
import { normName, personKey } from "@/lib/names";
import type { ResearchLeague } from "@/lib/research";

const TONIGHT = "2026-12-16T04:00:00Z"; // 10 PM Central on Dec 15, 11 PM Eastern
const READ = "2026-12-16T00:30:00Z";

const note = (player: string, team: string, level: InjuryLevel, over: Partial<InjuryNote> = {}): InjuryNote => ({
  player,
  team,
  position: null,
  level,
  status: level,
  part: null,
  note: null,
  updated: "2026-12-15T22:10Z",
  returnDate: null,
  ...over,
});
const report = (league: ResearchLeague, notes: InjuryNote[], goalies: AvailabilityReport["goalies"] = []) =>
  availabilityReport(league, { at: READ, v: notes }, goalies);
const who = (player: string, team: string | null, over: Partial<{ league: string; stat: string; startsAt: string }> = {}) => ({
  league: "NBA",
  player,
  team,
  stat: "Points",
  startsAt: TONIGHT,
  ...over,
});

describe("wording and age", () => {
  it("says why in a sentence, and nothing for a player who's fine", () => {
    assert.equal(sitSentence({ injury: note("Toumani Camara", "POR", "questionable", { part: "Illness" }) }), "Listed questionable (illness).");
    assert.equal(sitSentence({ goalie: { starter: "Cam Talbot", starts: false, confirmed: true } }), "Cam Talbot starts in goal.");
    assert.equal(sitSentence({ injury: note("A", "POR", "probable"), goalie: null }), "");
  });

  it("calls a report old once ESPN has missed several reads", () => {
    const now = Date.parse("2026-12-16T01:00:00Z");
    assert.equal(oldReport(READ, now), false);
    assert.equal(oldReport("2026-12-16T00:00:00Z", now), true);
    assert.equal(oldReport(null, now), false);
  });
});

describe("names", () => {
  it("match across accents, suffixes, dots and spacing", () => {
    assert.equal(normName("Nikola Jokić"), "nikola jokic");
    assert.equal(personKey("Jaren Jackson Jr."), personKey("Jaren Jackson"));
    assert.equal(personKey("C.J. McCollum"), personKey("CJ McCollum"));
    assert.notEqual(personKey("Jalen Williams"), personKey("Jaylin Williams"));
  });
});

describe("who may not play", () => {
  it("finds a listed player and leaves everyone else clear", () => {
    const find = availabilityFinder([report("NBA", [note("Toumani Camara", "POR", "questionable", { part: "Illness" }), note("Evan Mobley", "CLE", "active")])]);
    const camara = find(who("Toumani Camara", "POR"));
    assert.equal(camara.injury?.level, "questionable");
    assert.equal(mayNotPlay(camara), true);
    assert.equal(sitLabel(camara), "Questionable");
    assert.equal(surelyOut(camara, TONIGHT), false);
    const mobley = find(who("Evan Mobley", "CLE"));
    assert.equal(mobley.injury, null, "an active listing says nothing about sitting");
    assert.equal(mobley.asOf, READ, "the report was read, so this one is clear");
    assert.equal(mayNotPlay(mobley), false);
  });

  it("never takes one player's listing for another of the same name", () => {
    const find = availabilityFinder([report("NFL", [note("Lamar Jackson", "CAR", "out"), note("Someone Healthy", "BAL", "active")])]);
    assert.equal(find(who("Lamar Jackson", "BAL", { league: "NFL" })).injury, null, "Baltimore's is another player, though nobody there is hurt");
    assert.equal(find(who("Lamar Jackson", "CAR", { league: "NFL" })).injury?.level, "out");
    // A team code the report doesn't use at all is a spelling difference, not another player.
    assert.equal(find(who("Lamar Jackson", "CHA", { league: "NFL" })).injury?.level, "out");
    assert.equal(find(who("Lamar Jackson", null, { league: "NFL" })).injury?.level, "out");
  });

  it("says when it can't know: no report, an empty one, or a sport without one", () => {
    const find = availabilityFinder([availabilityReport("NBA", null), availabilityReport("NFL", { at: READ, v: [] })]);
    for (const p of [who("Anyone", "BOS"), who("Anyone", "KC", { league: "NFL" }), who("Anyone", "DUKE", { league: "CBB" })]) {
      const a = find(p);
      assert.equal(a.asOf, null);
      assert.equal(mayNotPlay(a), false);
    }
  });

  it("checks a goalie's stats against who starts in net", () => {
    const games = normalizeScoreboard("NHL", {
      events: [
        {
          date: "2026-12-16T00:00Z",
          competitions: [
            {
              competitors: [
                {
                  homeAway: "home",
                  team: { abbreviation: "DET" },
                  probables: [{ name: "probableStartingGoalie", athlete: { displayName: "Michal Postava" }, status: { type: "confirmed" } }],
                },
                {
                  homeAway: "away",
                  team: { abbreviation: "UTAH" },
                  probables: [{ name: "probableStartingGoalie", athlete: { displayName: "Karel Vejmelka" }, status: { type: "expected" } }],
                },
              ],
            },
          ],
        },
      ],
    });
    const goalies = startingGoalies(games);
    assert.deepEqual(goalies.map((g) => [g.team, g.player, g.confirmed]), [["DET", "Michal Postava", true], ["UTA", "Karel Vejmelka", false]]);
    const find = availabilityFinder([report("NHL", [note("Someone Else", "BOS", "out")], goalies)]);
    const saves = (player: string, team: string, startsAt = "2026-12-16T00:00:00Z") => find(who(player, team, { league: "NHL", stat: "Goalie Saves", startsAt }));
    assert.deepEqual(saves("Michal Postava", "DET").goalie, { starter: "Michal Postava", starts: true, confirmed: true });
    const backup = saves("Cam Talbot", "DET");
    assert.equal(mayNotPlay(backup), true);
    assert.equal(sitLabel(backup), "Not starting");
    assert.equal(surelyOut(backup, TONIGHT), true);
    assert.equal(sitLabel(saves("Connor Ingram", "UTA")), "May not start");
    assert.equal(saves("Cam Talbot", "DET", "2026-12-18T00:00:00Z").goalie, null, "another night's game is another starter");
    assert.equal(find(who("Dylan Larkin", "DET", { league: "NHL", stat: "Shots On Goal", startsAt: "2026-12-16T00:00:00Z" })).goalie, null, "only for a goalie's stats");
  });

  it("reads a listing for this game: ruled out, in doubt, or due back by then", () => {
    assert.equal(listingMeans(note("A", "BOS", "out"), TONIGHT), "out");
    assert.equal(listingMeans(note("A", "BOS", "doubtful"), TONIGHT), "out");
    assert.equal(listingMeans(note("A", "BOS", "day-to-day"), TONIGHT), "maybe");
    assert.equal(listingMeans(note("A", "BOS", "probable"), TONIGHT), null);
    const dueBack = note("A", "BOS", "out", { returnDate: "2026-12-15" });
    assert.equal(listingMeans(dueBack, TONIGHT), "maybe", "listed out of an earlier game");
    assert.equal(backBy(dueBack, TONIGHT), "2026-12-15", "an 11 PM Eastern game is still Dec 15");
    assert.equal(listingMeans(note("A", "BOS", "out", { returnDate: "2026-12-20" }), TONIGHT), "out");
  });

  it("names who was left out", () => {
    const find = availabilityFinder([report("NBA", [note("Toumani Camara", "POR", "questionable", { part: "Illness" }), note("Evan Mobley", "CLE", "out")])]);
    const [camara, mobley, fine] = withAvailability([who("Toumani Camara", "POR"), who("Evan Mobley", "CLE"), who("Cade Cunningham", "DET")], find);
    assert.equal(leftOutNote([camara!, fine!]), "Left out Toumani Camara: questionable (illness).");
    assert.equal(leftOutNote([camara!, mobley!]), "Left out Toumani Camara (questionable, illness) and Evan Mobley (out): they may not play.");
    assert.equal(leftOutNote([fine!]), null);
    assert.equal("injury" in fine!, false, "a clear player's line is left as it was");
  });
});
