import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  esportsLeague,
  firstSeenMove,
  hasMoved,
  isClosed,
  isOpen,
  isWatch,
  lineFromCompact,
  lineMove,
  markLeagueEmpty,
  mergeRead,
  pruneOld,
  summarize,
  watchRule,
  type EsportsLine,
  type FreshLine,
} from "./esports";

const raw = (over: Record<string, unknown> = {}) => ({
  id: "pp_1",
  league: "CS2",
  player: "fear",
  team: "fnatic",
  stat: "MAPS 1-2 Kills",
  period: "MAPS 1-2",
  line: 23.5,
  opponent: "VELQOR MAPS 1-2",
  starts_at: "2026-12-14T14:00:00.000Z",
  status: "active",
  observed_at: "2026-12-14T06:07:53.464Z",
  opening_line: 23.5,
  line_moves: 0,
  trending_count: 435,
  trending_change_1h: 303,
  ...over,
});

const fresh = (over: Partial<FreshLine> = {}): FreshLine => ({ ...lineFromCompact(raw(), "CS2")!, ...over });

const tracked = (over: Partial<EsportsLine> = {}): EsportsLine => ({
  ...fresh(),
  firstReadAt: "2026-12-14T06:00:00Z",
  lastReadAt: "2026-12-14T06:00:00Z",
  gone: false,
  samples: [],
  ...over,
});

describe("esports tracker", () => {
  it("reads a compact row and strips the period from the opponent", () => {
    const l = lineFromCompact(raw(), "CS2")!;
    assert.equal(l.opponent, "VELQOR");
    assert.equal(l.openingLine, 23.5);
    assert.equal(l.picks, 435);
    assert.equal(lineFromCompact(raw({ line: null }), "CS2"), null);
    assert.equal(lineFromCompact(raw({ trending_count: null }), "CS2")!.picks, null, "no count stays unknown");
    assert.equal(esportsLeague("val"), "VAL");
    assert.equal(esportsLeague("NBA"), null);
  });

  it("folds reads together, sampling only when something changed", () => {
    let lines = mergeRead({}, "CS2", [fresh()], "2026-12-14T06:00:00Z");
    assert.equal(lines.pp_1!.samples.length, 1);
    lines = mergeRead(lines, "CS2", [fresh()], "2026-12-14T07:00:00Z");
    assert.equal(lines.pp_1!.samples.length, 1, "nothing changed");
    assert.equal(lines.pp_1!.lastReadAt, "2026-12-14T07:00:00Z");
    lines = mergeRead(lines, "CS2", [fresh({ line: 25, lineMoves: 1, picks: 900 })], "2026-12-14T08:00:00Z");
    assert.equal(lines.pp_1!.samples.length, 2);
    assert.equal(lines.pp_1!.firstReadAt, "2026-12-14T06:00:00Z");
    assert.equal(firstSeenMove(lines.pp_1!)?.at, "2026-12-14T08:00:00Z");
    assert.equal(lineMove(lines.pp_1!), 1.5);
    // A later read without an opening line keeps the one known.
    lines = mergeRead(lines, "CS2", [fresh({ line: 25, openingLine: null })], "2026-12-14T09:00:00Z");
    assert.equal(lines.pp_1!.openingLine, 23.5);
  });

  it("marks lines missing from their league's read as gone, and leaves other games alone", () => {
    let lines = mergeRead({}, "CS2", [fresh(), fresh({ id: "pp_2" })], "2026-12-14T06:00:00Z");
    lines = mergeRead(lines, "VAL", [fresh({ id: "pp_v", league: "VAL" })], "2026-12-14T06:00:00Z");
    lines = mergeRead(lines, "CS2", [fresh()], "2026-12-14T07:00:00Z");
    assert.equal(lines.pp_2!.gone, true);
    assert.equal(lines.pp_v!.gone, false);
    lines = markLeagueEmpty(lines, "VAL");
    assert.equal(lines.pp_v!.gone, true);
    const now = Date.parse("2026-12-14T08:00:00Z");
    assert.equal(isOpen(lines.pp_1!, now), true);
    assert.equal(isClosed(lines.pp_1!, Date.parse("2026-12-14T15:00:00Z")), true);
    assert.deepEqual(Object.keys(pruneOld(lines, Date.parse("2027-01-10T00:00:00Z"))), []);
    assert.equal(Object.keys(pruneOld(lines, now)).length, 3);
  });

  it("counts a line that moved and came back as moved", () => {
    assert.equal(hasMoved(tracked({ line: 10.5, openingLine: 10.5, lineMoves: 2 })), true);
    assert.equal(hasMoved(tracked()), false);
    assert.equal(lineMove(tracked({ openingLine: null })), null);
  });

  it("summarizes moves and sets the watch bar from lines already moved", () => {
    const lines = [
      tracked({ id: "a", line: 25, lineMoves: 1, picks: 2000 }),
      tracked({ id: "b", line: 22, lineMoves: 2, picks: 1500 }),
      tracked({ id: "c", line: 24.5, lineMoves: 1, picks: 1800 }),
      tracked({ id: "d", picks: 1900 }),
      tracked({ id: "e", picks: 300 }),
      tracked({ id: "f", picks: null }),
    ];
    const s = summarize(lines);
    assert.equal(s.moved, 3);
    assert.equal(s.raised, 2);
    assert.equal(s.lowered, 1);
    assert.equal(s.avgMove, (1.5 + 1.5 + 1) / 3);
    assert.equal(s.movedPicks, 1800);
    assert.equal(s.unmovedPicks, (1900 + 300) / 2);
    const rule = watchRule(lines)!;
    assert.deepEqual(rule, { threshold: 1800, basis: "moved" });
    assert.deepEqual(
      lines.filter((l) => isWatch(l, rule)).map((l) => l.id),
      ["d"],
    );
  });

  it("falls back to the top quarter of picks when few lines have moved", () => {
    const lines = [100, 200, 300, 400, 500, 600, 700, 800].map((p, i) => tracked({ id: String(i), picks: p }));
    assert.deepEqual(watchRule(lines), { threshold: 700, basis: "top" });
    assert.equal(watchRule(lines.slice(0, 3)), null);
  });
});
