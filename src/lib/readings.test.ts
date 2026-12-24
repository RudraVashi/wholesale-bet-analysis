import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gameKey, propKey, type PickCandidate } from "@/lib/pick";
import {
  lineId,
  lineupLink,
  newReadings,
  settledBy,
  sheetWithReadings,
  withReadings,
  withWorths,
  worthKey,
  worthWhenSeen,
  type Reading,
  type Readings,
  type Worths,
} from "@/lib/readings";
import type { CheatRow, PropRow } from "@/lib/types";

const NOW = Date.parse("2026-12-16T23:30:00Z");
const TIP = "2026-12-17T01:00:00.000Z";
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

const row = (id: string, over: Partial<PropRow> = {}): PropRow => ({
  id,
  league: "NBA",
  player: `Player ${id}`,
  team: "DET",
  opponent: "PHX",
  stat: "Points",
  period: "Full game",
  line: 20.5,
  tier: "standard",
  canMore: true,
  canLess: true,
  startsAt: TIP,
  observedAt: ago(40),
  fixtureId: null,
  playerId: null,
  matched: false,
  unmatchedReason: null,
  quotes: [],
  api: { noVig: { over: 0.5, under: 0.5, books: 3 }, novigFair: null },
  ...over,
});

/** The row as the desk judges it. */
const judged = (r: PropRow, counted: number, over: Partial<PickCandidate> = {}): PickCandidate => {
  const line = over.line ?? r.line;
  const side = over.side ?? "over";
  const pk = propKey(r.player, r.stat, line);
  return {
    key: `${pk}|${side}`,
    propKey: pk,
    league: r.league,
    player: r.player,
    team: r.team,
    opponent: r.opponent,
    stat: r.stat,
    line,
    side,
    startsAt: r.startsAt,
    gameKey: gameKey(r.team, r.opponent, r.startsAt, r.player),
    fair: counted,
    counted,
    books: ["fanduel", "draftkings", "caesars", "betmgm"],
    pricesAsOf: ago(2),
    lineAsOf: r.observedAt,
    source: "board",
    rowId: r.id,
    adjusted: false,
    ...over,
  };
};

const seen = (minutes: number, over: Partial<Reading> = {}): Reading => ({ at: ago(minutes), line: 20.5, was: 0.5, more: true, less: true, startsAt: TIP, ...over });

/** What a look at `now` adds, after the looks in `before`. */
const look = (rows: PropRow[], candidates: PickCandidate[], readings: Readings, now = NOW, before: Worths = {}) =>
  newReadings(rows, candidates, readings, withWorths(before, candidates, now), now);

describe("PrizePicks' numbers since a page was read", () => {
  it("puts the last number seen on a saved line, and drops one that's gone", () => {
    const rows = [row("pp_1"), row("pp_2"), row("pp_3"), row("pp_4")];
    const out = withReadings(rows, { pp_1: seen(10, { line: 21.5, was: null, less: false }), pp_2: seen(10, { gone: true }), pp_3: seen(10, { was: 0.57 }) });
    assert.deepEqual(out.map((r) => [r.id, r.line, r.observedAt, r.was, r.canLess]), [
      ["pp_1", 21.5, ago(10), null, false],
      ["pp_3", 20.5, ago(10), 0.57, true],
      ["pp_4", 20.5, ago(40), undefined, true],
    ]);
    // PrizePicks' own chance was for the number it had.
    assert.equal(out[0]!.api.noVig, null);
    assert.equal(out[1]!.api.noVig?.over, 0.5);
  });

  it("knows since when the number has been up", () => {
    const up = (r: PropRow, reading: Reading) => withReadings([r], { [r.id]: reading })[0]!.since;
    // The same one as when the page was read, or another since.
    assert.equal(up(row("pp_1"), seen(10)), ago(40));
    assert.equal(up(row("pp_1", { since: ago(90) }), seen(10)), ago(90));
    assert.equal(up(row("pp_1"), seen(10, { line: 21.5 })), ago(10));
    // PrizePicks' own time is the best there is.
    assert.equal(up(row("pp_1"), seen(10, { line: 21.5, since: ago(25) })), ago(25));
    // A page with prices of its own had its number for some time before.
    const quotes = [{ book: "novig", side: "over" as const, line: 20.5, sameLine: true, american: -110, decimal: 1.91, contract: null, implied: 0.524, stale: false, observedAt: ago(40) }];
    assert.equal(up(row("pp_1", { quotes }), seen(10)), undefined);
    // What the free list says of it is passed on.
    const r = row("pp_1", { was: 0.5 });
    assert.equal(look([r], [judged(r, 0.51, { line: 22.5, lineAsOf: ago(5), since: ago(15) })], { pp_1: seen(40) }).pp_1!.since, ago(15));
  });

  it("doesn't take old prices for what a new number was worth", () => {
    const r = row("pp_1");
    assert.deepEqual(withWorths({}, [judged(r, 0.58, { early: true })], NOW), {});
    assert.deepEqual(Object.keys(withWorths({}, [judged(r, 0.58)], NOW)), [worthKey(r)]);
  });

  it("leaves a copy read later alone, even of a line that was gone", () => {
    const rows = [row("pp_1", { line: 22.5, observedAt: ago(1) })];
    assert.deepEqual(withReadings(rows, { pp_1: seen(10, { gone: true }) }), rows);
  });

  it("keeps what a pick was worth when its number was read, and only then", () => {
    const r = row("pp_1", { observedAt: ago(1) });
    const first = look([r], [judged(r, 0.57, { side: "under" })], {});
    assert.deepEqual(first.pp_1, { at: ago(1), line: 20.5, was: 0.43, more: true, less: true, startsAt: TIP });
    // Prices have moved since, the number hasn't been seen again: nothing new.
    assert.deepEqual(look(withReadings([r], first), [judged(r, 0.62)], first, NOW + 10 * 60_000), {});
    // Read 40 minutes ago, and first judged now: no telling what it was worth then.
    const old = row("pp_2");
    assert.deepEqual(look([old], [judged(old, 0.62)], {}), {});
  });

  it("learns from the free list, at no cost, that a number still stands or has changed", () => {
    const r = row("pp_1", { was: 0.5 });
    const had = { pp_1: seen(40) };
    const at = (minutes: number, more: number): Worths => ({ [worthKey(r)]: [[NOW - minutes * 60_000, more]] });
    // Worth 58 at the last look, then seen on the list: what it's worth by now doesn't come into it.
    const same = look([r], [judged(r, 0.61, { lineAsOf: ago(5) })], had, NOW, at(10, 0.58));
    assert.deepEqual([same.pp_1!.at, same.pp_1!.was], [ago(5), 0.58]);
    const other = look([r], [judged(r, 0.51, { line: 22.5, lineAsOf: ago(5) })], had);
    assert.deepEqual([other.pp_1!.line, other.pp_1!.was], [22.5, null]);
    assert.equal(withReadings([r], other)[0]!.line, 22.5);
    // First worth something after the list saw it: the number may have changed since.
    assert.deepEqual(look([r], [judged(r, 0.58, { lineAsOf: ago(20) })], had, NOW, at(10, 0.58)), {});
    // An older sighting of another number is the one PrizePicks moved off.
    assert.deepEqual(look([r], [judged(r, 0.51, { line: 19.5, lineAsOf: ago(50) })], had), {});
  });

  it("keeps to standard lines of games still to come", () => {
    const rows = [row("pp_1", { tier: "goblin", observedAt: ago(1) }), row("pp_2", { startsAt: ago(5), observedAt: ago(1) })];
    assert.deepEqual(look(rows, rows.map((r) => judged(r, 0.58)), {}), {});
  });

  it("remembers an hour of what a line was worth, by the time its number was seen", () => {
    const r = row("pp_1");
    const key = worthKey(r);
    let worths: Worths = {};
    for (const [minutes, p] of [[70, 0.5], [30, 0.51], [20, 0.52], [10, 0.58]] as const) worths = withWorths(worths, [judged(r, p)], NOW - minutes * 60_000);
    // Both sides of it, and a second judgement of the same look, count once.
    worths = withWorths(worths, [judged(r, 0.6), judged(r, 0.4, { side: "under" })], NOW);
    worths = withWorths(worths, [judged(r, 0.39, { side: "under" })], NOW + 60_000);
    assert.deepEqual(worths[key]!.map(([, p]) => p), [0.51, 0.52, 0.58, 0.61]);
    const then = (minutes: number) => worthWhenSeen(worths, key, ago(minutes));
    assert.deepEqual([then(0), then(5), then(15), then(25), then(35)], [0.61, 0.58, 0.52, 0.51, null]);
    // A look right after a page was read knows what its numbers were worth.
    assert.equal(then(12), 0.58);
    assert.equal(worthWhenSeen(worths, "another", ago(0)), null);
    assert.equal(worthWhenSeen(worths, key, null), null);
    assert.deepEqual(withWorths(worths, [], NOW + 90 * 60_000), {});
  });
});

describe("numbers asked for again on the whole board and the free list", () => {
  const listed = (id: string | null, over: Partial<CheatRow> = {}): CheatRow => ({
    section: "board",
    ...(id ? { id } : {}),
    league: "NBA",
    player: "Player",
    team: "DET",
    opponent: "PHX",
    startsAt: TIP,
    stat: "Points",
    line: 20.5,
    tier: "standard",
    side: "over",
    fair: 0.56,
    adjustedPayout: null,
    books: ["fanduel"],
    seenAt: ago(30),
    sides: ["over", "under"],
    ...over,
  });
  const seen = (over: Partial<Reading> = {}): Reading => ({ at: ago(1), line: 20.5, was: null, more: true, less: true, startsAt: TIP, ...over });

  it("drops one that's gone, so it isn't asked for again", () => {
    assert.deepEqual(sheetWithReadings([listed("pp_1"), listed("pp_2")], { pp_1: seen({ gone: true }) }, null).map((r) => r.id), ["pp_2"]);
  });

  it("keeps one that's still up, seen just now, with the sides still offered", () => {
    const [r] = sheetWithReadings([listed("pp_1")], { pp_1: seen({ less: false }) }, null);
    assert.equal(r!.seenAt, ago(1));
    assert.deepEqual(r!.sides, ["over"]);
    assert.equal(r!.fair, 0.56);
  });

  it("prices a changed number anew", () => {
    assert.equal(sheetWithReadings([listed("pp_1", { since: ago(90) })], { pp_1: seen() }, null)[0]!.since, ago(90));
    assert.equal(sheetWithReadings([listed("pp_1", { since: ago(90) })], { pp_1: seen({ line: 21.5 }) }, null)[0]!.since, ago(1));
    const [r] = sheetWithReadings([listed("pp_1")], { pp_1: seen({ line: 21.5 }) }, null);
    assert.equal(r!.line, 21.5);
    assert.equal(r!.fair, null);
    assert.deepEqual(r!.books, []);
  });

  it("goes by whichever saw it last, and leaves lines without an id alone", () => {
    const rows = [listed("pp_1", { seenAt: ago(0) }), listed(null), listed("pp_2", { seenAt: undefined })];
    assert.equal(sheetWithReadings(rows, { pp_1: seen({ gone: true }), pp_2: seen({ gone: true }) }, ago(0)).length, 3, "a board read later still has it");
    assert.equal(sheetWithReadings(rows, { pp_2: seen({ gone: true }) }, ago(20)).length, 2, "the list saw it before the answer");
  });
});

describe("numbers ready for an entry", () => {
  it("takes a number read moments ago, or confirmed for an entry before", () => {
    const settled = settledBy([propKey("Player pp_2", "Points", 20.5)], NOW);
    assert.equal(settled(judged(row("pp_1", { observedAt: ago(3) }), 0.6)), true);
    // Read at the last look.
    assert.equal(settled(judged(row("pp_1", { observedAt: ago(10) }), 0.6)), false);
    assert.equal(settled(judged(row("pp_2", { observedAt: ago(10) }), 0.6)), true);
    // The same player at a number PrizePicks has changed to since.
    assert.equal(settled(judged(row("pp_2", { line: 21.5, observedAt: ago(10) }), 0.6)), false);
    assert.equal(settled(judged(row("pp_3"), 0.6, { lineAsOf: null })), false);
    // With no credit to read it again, as it was last seen has to do.
    assert.equal(settledBy([], NOW, false)(judged(row("pp_1", { observedAt: ago(10) }), 0.6)), true);
  });

  it("waits for the free list to see a number again once the pick is good: it can't be asked for", () => {
    const listed = (was: number | null) => judged(row("pp_3", { observedAt: ago(10) }), 0.6, { rowId: null, was });
    for (const canRead of [true, false]) {
      const settled = settledBy([], NOW, canRead);
      assert.deepEqual([null, 0.5, 0.57].map((was) => settled(listed(was))), [false, false, true]);
    }
    assert.equal(settledBy([propKey("Player pp_3", "Points", 20.5)], NOW)(listed(null)), true);
  });

  it("makes a link that fills in PrizePicks, and says which picks it can't", () => {
    const picks = [
      { rowId: "pp_10103420", side: "over" as const, line: 24.5 },
      { rowId: "pp_10170672", side: "under" as const, line: 26 },
      { rowId: null, side: "under" as const, line: 7.5 },
    ];
    assert.equal(lineId(picks[0]!), "10103420");
    assert.deepEqual(lineupLink(picks), { url: "https://app.prizepicks.com/?projections=10103420-o-24.5,10170672-u-26", missing: [picks[2]] });
    assert.equal(lineupLink([picks[2]!]), null);
    assert.equal(lineupLink([]), null);
  });
});
