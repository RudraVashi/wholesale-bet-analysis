import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canGrade, gradeFromLogs, readyToGrade, type GradeRequest } from "./grade";
import type { GameLogEntry } from "./research";

const HOUR = 3600_000;
const start = "2026-12-12T00:30:00.000Z";
const t0 = Date.parse(start);

const req = (over: Partial<GradeRequest> = {}): GradeRequest => ({
  id: "2026-12-11|x",
  league: "NBA",
  player: "Test Player",
  team: "PHI",
  opponent: "BOS",
  stat: "Points",
  line: 23.5,
  side: "under",
  startsAt: start,
  ...over,
});

const game = (over: Partial<GameLogEntry> = {}): GameLogEntry => ({
  date: "2026-12-12T00:30:00.000Z",
  season: "2026-27",
  postseason: false,
  opp: "BOS",
  home: false,
  stats: { points: 19, totalRebounds: 4, assists: 6 },
  final: true,
  ...over,
});

describe("auto-grading", () => {
  it("waits until the game should be over", () => {
    assert.equal(readyToGrade(req(), t0 + 2 * HOUR), false);
    assert.equal(readyToGrade(req(), t0 + 3 * HOUR), true);
    assert.equal(readyToGrade(req({ league: "CBB" }), t0 + 99 * HOUR), false);
    const early = gradeFromLogs(req(), [game()], t0 + HOUR);
    assert.equal(early.result, null);
    assert.equal(early.retry, true);
  });

  it("knows which leagues it can look up", () => {
    assert.deepEqual(["NBA", "nfl", "NHL", "TENNIS", "CFB", "CBB", "SOCCER"].map(canGrade), [true, true, true, true, false, false, false]);
  });

  it("grades hits, misses and pushes from the box score", () => {
    const now = t0 + 5 * HOUR;
    const under = gradeFromLogs(req(), [game()], now);
    assert.equal(under.result, "hit");
    assert.equal(under.actual, 19);
    assert.match(under.note, /19 Points: under 23\.5/);
    assert.equal(gradeFromLogs(req({ side: "over" }), [game()], now).result, "miss");
    assert.equal(gradeFromLogs(req({ line: 19 }), [game()], now).result, "push");
    assert.equal(gradeFromLogs(req({ stat: "Pts+Rebs+Asts", side: "over", line: 28.5 }), [game()], now).result, "hit");
  });

  it("scores first-quarter points by the play-by-play, never by the whole game", () => {
    const now = t0 + 5 * HOUR;
    const quarter = req({ stat: "1Q Points", line: 5.5, side: "over" });
    const hit = gradeFromLogs(quarter, [game({ firstQuarter: 7 })], now);
    assert.deepEqual([hit.result, hit.actual, hit.note], ["hit", 7, "7 points in the first quarter: over 5.5."]);
    assert.equal(gradeFromLogs(quarter, [game({ firstQuarter: 0 })], now).result, "miss");
    // Sat it out and played later: PrizePicks' rules don't say, so neither does the desk. Never having played is another matter.
    const later = gradeFromLogs(quarter, [game({ firstQuarter: null })], now);
    assert.deepEqual([later.result, later.retry], [null, false]);
    assert.match(later.note, /by hand/);
    assert.equal(gradeFromLogs(quarter, [game({ firstQuarter: null, stats: {} })], now).result, "void");
    // Not read yet: waits, and says so once it has waited long enough.
    const early = gradeFromLogs(quarter, [game()], now);
    assert.deepEqual([early.result, early.actual, early.retry], [null, null, true]);
    const late = gradeFromLogs(quarter, [game()], t0 + 31 * HOUR);
    assert.deepEqual([late.result, late.retry], [null, false]);
    assert.match(late.note, /by hand/);
  });

  it("picks the game against the right opponent, not another day's", () => {
    const now = t0 + 5 * HOUR;
    const logs = [game({ date: "2026-12-10T00:30:00.000Z", stats: { points: 40 } }), game()];
    assert.equal(gradeFromLogs(req(), logs, now).actual, 19);
    // A same-day entry against someone else isn't this game.
    assert.equal(gradeFromLogs(req(), [game({ opp: "NYK" }), game({ opp: "MIA" })], now).result, null);
  });

  it("waits for a late box score, then voids a player who didn't play", () => {
    const missing = gradeFromLogs(req(), [], t0 + 5 * HOUR);
    assert.equal(missing.result, null);
    assert.equal(missing.retry, true);
    assert.equal(gradeFromLogs(req(), [], t0 + 31 * HOUR).result, "void");
    assert.equal(gradeFromLogs(req(), [game({ stats: {} })], t0 + 5 * HOUR).result, "void");
  });

  it("waits for ESPN's final result, and leaves what it can't read to the user", () => {
    const live = gradeFromLogs(req(), [game({ final: false })], t0 + 4 * HOUR);
    assert.equal(live.result, null);
    assert.equal(live.retry, true);
    assert.equal(gradeFromLogs(req(), [game({ final: false })], t0 + 9 * HOUR).result, "hit");
    const odd = gradeFromLogs(req({ stat: "Made Free Throws Per Quarter" }), [game()], t0 + 5 * HOUR);
    assert.equal(odd.result, null);
    assert.equal(odd.retry, false);
    assert.equal(gradeFromLogs(req({ league: "SOCCER" }), [], t0 + 99 * HOUR).retry, false);
  });
});
