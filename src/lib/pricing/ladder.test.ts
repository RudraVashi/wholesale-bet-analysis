import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { crossedLines, ladders, sameGame, settle, type Rung } from "@/lib/pricing/ladder";
import { moveChance, spreadFor } from "@/lib/pricing/move";

const POINTS = spreadFor("NBA", "Points")!;
const STEALS = spreadFor("NBA", "Steals")!;

const rung = (line: number, over: number, more: Partial<Rung> = {}): Rung => ({ line, over, books: ["novig"], basis: "sheet", ...more });
const numbers = (rungs: Rung[]) => rungs.map((r) => r.line).sort((a, b) => a - b);

describe("a player's numbers for one stat", () => {
  it("keeps prices that fall the way the stat says they should", () => {
    const fair = [14.5, 19.5, 24.5, 29.5].map((l) => rung(l, moveChance(24.5, 0.5, l, POINTS), { standard: l === 24.5 }));
    assert.deepEqual(numbers(settle(fair, POINTS).stand), [14.5, 19.5, 24.5, 29.5]);
    assert.deepEqual(settle(fair, POINTS).crossed, []);
  });

  it("drops a price that says the easier number is less likely, or only just likelier", () => {
    const main = rung(24.5, 0.5, { standard: true });
    assert.deepEqual(numbers(settle([main, rung(19.5, 0.48)], POINTS).crossed), [19.5]);
    assert.deepEqual(numbers(settle([main, rung(19.5, 0.5)], POINTS).crossed), [19.5]);
    // The books would have 19.5 near 75%. 55% is under half of the way there; 68% isn't.
    assert.deepEqual(numbers(settle([main, rung(19.5, 0.55)], POINTS).crossed), [19.5]);
    assert.deepEqual(numbers(settle([main, rung(19.5, 0.68)], POINTS).crossed), []);
    assert.deepEqual(numbers(settle([main, rung(29.5, 0.49)], POINTS).crossed), [29.5]);
    // Half a steal and 2.5 steals can't both be 45 in 100.
    assert.deepEqual(settle([rung(0.5, 0.452), rung(2.5, 0.449)], STEALS).crossed.length, 1);
  });

  it("goes by the standard line, then sportsbooks, then more books, then the price nearer even", () => {
    const odd = rung(19.5, 0.45, { basis: "books", books: ["fanduel", "draftkings", "pinnacle"] });
    assert.deepEqual(numbers(settle([odd, rung(24.5, 0.5, { standard: true })], POINTS).crossed), [19.5]);
    assert.deepEqual(numbers(settle([odd, rung(24.5, 0.5, { books: ["kalshi", "novig", "fanduel", "betrivers"] })], POINTS).crossed), [24.5]);
    assert.deepEqual(numbers(settle([rung(19.5, 0.45, { books: ["kalshi", "novig"] }), rung(24.5, 0.5)], POINTS).crossed), [24.5]);
    assert.deepEqual(numbers(settle([rung(19.5, 0.35), rung(24.5, 0.5)], POINTS).crossed), [19.5]);
  });

  it("asks only for the right order where the stat's spread isn't tested", () => {
    const main = rung(24.5, 0.5, { standard: true });
    assert.deepEqual(numbers(settle([main, rung(19.5, 0.51)], null).crossed), []);
    assert.deepEqual(numbers(settle([main, rung(19.5, 0.49)], null).crossed), [19.5]);
  });

  it("doesn't hold numbers far apart to the curve's tails", () => {
    const main = rung(24.5, 0.5, { standard: true });
    assert.ok(moveChance(24.5, 0.5, 9.5, POINTS) > 0.96);
    assert.deepEqual(numbers(settle([main, rung(9.5, 0.8)], POINTS).crossed), []);
    assert.deepEqual(numbers(settle([main, rung(9.5, 0.7)], POINTS).crossed), [9.5]);
  });

  it("lets one bad price go without taking the good ones with it", () => {
    const main = rung(24.5, 0.5, { standard: true });
    const { stand, crossed } = settle([rung(14.5, 0.3), rung(19.5, 0.74), main, rung(29.5, 0.27)], POINTS);
    assert.deepEqual([numbers(stand), numbers(crossed)], [[19.5, 24.5, 29.5], [14.5]]);
  });
});

describe("gathering lines into ladders", () => {
  const SEVEN = "2026-12-17T00:00:00.000Z";
  const line = (over: Partial<{ league: string; player: string; stat: string; startsAt: string | null; line: number; p: number | null }> = {}) => ({
    league: "NBA",
    player: "Paul George",
    stat: "Steals",
    startsAt: SEVEN as string | null,
    line: 1.5,
    p: 0.4 as number | null,
    ...over,
  });

  it("takes one player, stat and game at a time", () => {
    const late = line({ startsAt: "2026-12-17T00:10:00.000Z", line: 0.5 });
    const next = line({ startsAt: "2026-12-19T00:00:00.000Z" });
    const groups = ladders([line(), late, next, line({ stat: "Points" }), line({ player: "PAUL  GEORGE" , line: 2.5 })], (l) => l);
    assert.deepEqual(groups.map((g) => g.map((l) => l.line)), [[1.5, 0.5, 2.5], [1.5], [1.5]]);
  });

  it("puts a line with no start time with the player's game", () => {
    assert.equal(sameGame(null, SEVEN), true);
    assert.equal(sameGame("2026-12-17T03:00:00.000Z", SEVEN), true);
    assert.equal(sameGame("2026-12-18T00:00:00.000Z", SEVEN), false);
    // Two games are never joined up by a line that could be either's.
    const two = ladders([line({ startsAt: null }), line(), line({ startsAt: "2026-12-19T00:00:00.000Z" })], (l) => l);
    assert.deepEqual(two.map((g) => g.length), [2, 1]);
  });

  it("keeps a half's numbers apart from the whole game's", () => {
    const parts = ["Full game", "1st Half", "Game", undefined].map((period) => ({ ...line(), period }));
    assert.deepEqual(ladders(parts, (l) => l).map((g) => g.map((l) => l.period)), [["Full game", "Game", undefined], ["1st Half"]]);
  });

  it("finds the lines whose price can't be right, and never blames one with no price", () => {
    const lines = [line({ line: 0.5, p: 0.45 }), line({ line: 1.5, p: 0.4 }), line({ line: 2.5, p: 0.44 }), line({ line: 3.5, p: null })];
    const crossed = crossedLines(lines, {
      at: (l) => l,
      rung: (l) => (l.p == null ? null : rung(l.line, l.p, { standard: l.line === 1.5 })),
      spread: () => STEALS,
    });
    assert.deepEqual([...crossed].map((l) => l.line).sort(), [0.5, 2.5]);
  });
});
