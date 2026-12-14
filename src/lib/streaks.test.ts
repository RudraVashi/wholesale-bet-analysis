import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { afterRuns, currentRun, findCell, outcomes, studyGroup } from "./streaks";

describe("streak study", () => {
  it("scores games against the line, dropping pushes", () => {
    assert.deepEqual(outcomes([10, 8, 9, 12], 9), [1, 0, 1]);
  });

  it("counts what happened after each run of k or more", () => {
    // over x3, under, over x4, over
    const seq = [1, 1, 1, 0, 1, 1, 1, 1, 1] as (0 | 1)[];
    // after 3+ overs: game 4 (under), game 8 (over), game 9 (over) => 3 events, 2 same
    assert.deepEqual(afterRuns(seq, 3, "over"), { events: 3, same: 2 });
    assert.deepEqual(afterRuns(seq, 1, "under"), { events: 1, same: 0 });
  });

  it("reads the run going into the next game, newest first", () => {
    assert.deepEqual(currentRun([12, 11, 15, 7], 9.5), { side: "over", length: 3 });
    assert.deepEqual(currentRun([4, 5, 12], 9.5), { side: "under", length: 2 });
    assert.equal(currentRun([], 9.5), null);
  });

  it("compares the next game with the players' usual rate and skips short histories", () => {
    const always = Array.from({ length: 30 }, () => 1 as const);
    const short = [1, 1, 1, 1, 1, 1] as (0 | 1)[];
    const g = studyGroup("NBA", [always, short], [5]);
    assert.equal(g.lines, 1);
    const over = g.cells.find((c) => c.side === "over" && c.k === 5)!;
    assert.equal(over.events, 25);
    assert.equal(over.continued, 1);
    assert.equal(over.usual, 1);
    const under = g.cells.find((c) => c.side === "under")!;
    assert.equal(under.events, 0);
    assert.equal(under.continued, null);
    const study = { observedAt: "", groups: [g], missingPlayers: 0, note: "" };
    assert.equal(findCell(study, "NBA", "over", 8)?.cell.k, 5);
    assert.equal(findCell(study, "NBA", "under", 5), null);
  });
});
