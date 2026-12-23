import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { firstQuarterPoints, isFirstQuarter } from "@/lib/first-quarter";

const player = (id: string, starter = false) => ({ starter, athlete: { id } });
const scores = (quarter: number, team: string, who: string, points: number, assist?: string) => ({
  period: { number: quarter },
  type: { text: "Jump Shot" },
  scoringPlay: true,
  scoreValue: points,
  team: { id: team },
  participants: [who, assist].filter((x) => x != null).map((id) => ({ athlete: { id } })),
});
const comesOn = (quarter: number, who: string, off: string) => ({ period: { number: quarter }, type: { text: "Substitution" }, scoringPlay: false, scoreValue: 0, participants: [{ athlete: { id: who } }, { athlete: { id: off } }] });
const missed = (quarter: number, who: string) => ({ period: { number: quarter }, type: { text: "Jump Shot" }, scoringPlay: false, scoreValue: 0, team: { id: "H" }, participants: [{ athlete: { id: who } }] });

const summary = (home: string, away: string, plays: unknown[]) => ({
  header: {
    competitions: [
      {
        competitors: [
          { team: { id: "H" }, linescores: [{ displayValue: home }, { displayValue: "30" }] },
          { team: { id: "A" }, linescores: [{ displayValue: away }, { displayValue: "28" }] },
        ],
      },
    ],
  },
  boxscore: {
    players: [{ statistics: [{ athletes: [player("ann", true), player("bea"), player("cal")] }] }, { statistics: [{ athletes: [player("dan", true), player("eve", true)] }] }],
  },
  plays,
});
const PLAYS = [scores(1, "H", "ann", 3, "bea"), scores(1, "A", "dan", 2), missed(1, "ann"), comesOn(1, "bea", "ann"), scores(1, "H", "bea", 1), scores(1, "H", "ann", 2), scores(2, "H", "ann", 2), comesOn(2, "cal", "bea"), scores(2, "H", "cal", 3)];

describe("first-quarter points", () => {
  it("is its own stat, however it's written", () => {
    assert.ok(isFirstQuarter("1Q Points") && isFirstQuarter("1qpoints"));
    assert.ok(!isFirstQuarter("Points") && !isFirstQuarter("1Q Rebounds"));
  });

  it("counts what each player scored in it, and who was on the floor", () => {
    // Eve started and didn't score. Cal came on in the second quarter, so isn't there.
    assert.deepEqual(firstQuarterPoints(summary("6", "2", PLAYS)), { ann: 5, bea: 1, dan: 2, eve: 0 });
  });

  it("says nothing when it can't be sure", () => {
    // A basket is missing from the list.
    assert.equal(firstQuarterPoints(summary("8", "2", PLAYS)), null);
    // Still being played.
    assert.equal(firstQuarterPoints(summary("6", "2", PLAYS.slice(0, 6))), null);
    // Nobody's named on one.
    assert.equal(firstQuarterPoints(summary("6", "2", [{ ...PLAYS[0]!, participants: [] }, ...PLAYS.slice(1)])), null);
    for (const nothing of [null, {}, { plays: [] }, { ...summary("6", "2", PLAYS), header: {} }]) assert.equal(firstQuarterPoints(nothing), null);
  });
});
