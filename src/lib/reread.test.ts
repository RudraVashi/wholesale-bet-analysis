import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gameKey, propKey, type PickCandidate } from "@/lib/pick";
import { barsFrom, judgeAll } from "@/lib/plain";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import { REREAD_PICKS, repricePlan, rereadPlan } from "@/lib/reread";

const NOW = Date.parse("2026-12-16T23:30:00Z");
const TIP = "2026-12-17T01:00:00.000Z";
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const OPTS = { now: NOW, payouts: FALLBACK_PAYOUTS, minEdge: 0.01, minEv: 0.02, sure: [] as string[], late: false };

/** A pick from a bought page, each from its own game: `read` minutes ago, worth `was` then. */
function pick(player: string, counted: number, read: number, was: number | null = counted, over: Partial<PickCandidate> = {}): PickCandidate {
  const pk = propKey(player, "Points", 20.5);
  const team = player.toUpperCase();
  return {
    key: `${pk}|under`,
    propKey: pk,
    league: "NBA",
    player,
    team,
    opponent: "ZZZ",
    stat: "Points",
    line: 20.5,
    side: "under",
    startsAt: TIP,
    gameKey: gameKey(team, "ZZZ", TIP, player),
    fair: counted,
    counted,
    basis: "books",
    books: ["fanduel", "draftkings", "caesars", "betmgm"],
    pricesAsOf: ago(2),
    lineAsOf: ago(read),
    was,
    source: "board",
    rowId: `pp_${player}`,
    adjusted: false,
    ...over,
  };
}
const free = (player: string, counted: number, was: number | null = counted) => pick(player, counted, 20, was, { rowId: null });
const names = (picks: PickCandidate[]) => picks.map((c) => c.player);

describe("reading an entry's numbers again", () => {
  it("asks for what an entry leans on, and not for what was just read or is only on the free list", () => {
    const picks = [pick("ann", 0.6, 30), pick("bea", 0.59, 2), free("cat", 0.53), pick("dee", 0.5, 30)];
    assert.deepEqual(names(rereadPlan(picks, OPTS)), ["ann"]);
  });

  it("costs nothing when there's no entry, or one from numbers just read", () => {
    assert.deepEqual(rereadPlan([pick("ann", 0.6, 30), pick("bea", 0.52, 30)], OPTS), []);
    assert.deepEqual(rereadPlan([pick("ann", 0.6, 2), pick("bea", 0.6, 2), pick("cat", 0.64, 30)], OPTS), []);
    assert.deepEqual(rereadPlan([], OPTS), []);
  });

  it("leaves an entry that needs a free-list number to the list itself", () => {
    // Nothing to pay for yet: if the list drops Bea, Ann's number is worth nothing.
    assert.deepEqual(rereadPlan([pick("ann", 0.6, 30), free("bea", 0.6, null)], OPTS), []);
    assert.deepEqual(names(rereadPlan([pick("ann", 0.6, 30), free("bea", 0.6)], OPTS)), ["ann"]);
    assert.deepEqual(rereadPlan([free("ann", 0.6), free("bea", 0.6)], OPTS), []);
  });

  it("doesn't ask twice about a line that was read for an entry already", () => {
    const picks = [pick("ann", 0.6, 30), pick("bea", 0.6, 30)];
    assert.deepEqual(names(rereadPlan(picks, OPTS)), ["ann", "bea"]);
    assert.deepEqual(rereadPlan(picks, { ...OPTS, sure: picks.map((c) => c.propKey) }), []);
    assert.deepEqual(names(rereadPlan(picks, { ...OPTS, sure: [picks[0]!.propKey] })), ["bea"]);
  });

  it("still asks after a number that was good when it was read, more than an hour ago", () => {
    assert.deepEqual(names(rereadPlan([pick("ann", 0.6, 80), pick("bea", 0.6, 2)], OPTS)), ["ann"]);
  });

  it("fills the request with other picks that would be good, the likeliest to have kept their number first", () => {
    const same = { gameKey: "one game" };
    const picks = [
      pick("ann", 0.62, 30, 0.62, same),
      pick("bea", 0.61, 30),
      // From games the entry already has a pick in, or good only since.
      pick("cat", 0.6, 30, 0.6, same),
      pick("dee", 0.7, 30, 0.5),
      pick("eve", 0.59, 30, 0.59, same),
      pick("fay", 0.58, 30, 0.58, same),
      pick("gus", 0.57, 30, 0.57, same),
      pick("out", 0.6, 30, 0.6, { injury: { player: "out", team: "OUT", position: null, level: "out", status: "Out", part: null, note: null, updated: null, returnDate: null } }),
    ];
    const asked = rereadPlan(picks, OPTS);
    assert.deepEqual(names(asked), ["ann", "bea", "cat", "eve", "fay", "gus"]);
    assert.equal(asked.length, REREAD_PICKS);
  });

  it("tries one pick that turned good since, once the credit has no better use, and never two", () => {
    const turned = [pick("ann", 0.62, 40, 0.5), pick("bea", 0.6, 2)];
    assert.deepEqual(rereadPlan(turned, OPTS), []);
    assert.deepEqual(names(rereadPlan(turned, { ...OPTS, late: true })), ["ann"]);
    assert.deepEqual(rereadPlan([pick("ann", 0.62, 40, 0.5), pick("bea", 0.62, 40, 0.5)], { ...OPTS, late: true }), []);
    // An entry from numbers that were good all along comes first.
    const both = [pick("ann", 0.7, 40, 0.5), pick("bea", 0.6, 30), pick("cat", 0.6, 30)];
    assert.deepEqual(names(rereadPlan(both, { ...OPTS, late: true })), ["bea", "cat", "ann"]);
  });

  it("reads the likelier side of a line listed the other way", () => {
    const more = pick("ann", 0.4, 30, 0.4, { side: "over", key: `${propKey("ann", "Points", 20.5)}|over` });
    assert.deepEqual(rereadPlan([more, pick("bea", 0.6, 2)], OPTS).map((c) => [c.player, c.side]), [["ann", "under"]]);
  });
});

describe("reading a game's prices again", () => {
  const plan = (picks: PickCandidate[]) => repricePlan(judgeAll(picks, barsFrom(FALLBACK_PAYOUTS, 0.01, 0.02), NOW), NOW);

  it("starts with numbers newer than the prices, the likeliest first, then good picks", () => {
    const early = (player: string, counted: number) => pick(player, counted, 1, null, { early: true, since: ago(3) });
    const got = plan([pick("ann", 0.6, 2), early("bea", 0.53), early("cat", 0.56), pick("dee", 0.52, 2), early("eve", 0.51), pick("fay", 0.6, 30)]);
    assert.deepEqual(got.map((l) => l.player), ["cat", "bea", "ann"]);
    assert.deepEqual(got[0], { league: "NBA", player: "cat", stat: "Points", startsAt: TIP, after: 5 * 60_000 });
    // A good pick's prices only need to be recent, for how far off its game is: 90 minutes here, then six hours.
    assert.equal(got[2]!.after, 15 * 60_000);
    assert.equal(plan([pick("ann", 0.6, 2, 0.6, { startsAt: new Date(NOW + 6 * 3600_000).toISOString() })])[0]!.after, 60 * 60_000);
    assert.deepEqual(plan([pick("dee", 0.52, 2)]), []);
  });
});
