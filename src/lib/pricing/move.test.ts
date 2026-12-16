import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { twoWayOver } from "@/lib/pricing/devig";
import { believable, fairAtLine, fairPoints, typicalNumber, type FairOptions } from "@/lib/pricing/fair";
import { distance, fittedSpreads, impliedMean, MAX_DISTANCE, moveChance, moveNoise, overAt, spreadFor, statName } from "@/lib/pricing/move";
import { logit } from "@/lib/pricing/odds";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import { isFullGame, priceRow } from "@/lib/pricing/price-row";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import type { PropRow, Quote } from "@/lib/types";

const close = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} not within ${tol} of ${b}`);
const POINTS = spreadFor("NBA", "Points")!;

/** A book's two-sided price with this no-vig chance of More and a 4.5% hold. */
function pair(book: string, over: number, line: number): Quote[] {
  const q = (side: "over" | "under", p: number): Quote => ({
    book,
    side,
    line,
    sameLine: false,
    american: null,
    decimal: 1 / (p * 1.045),
    contract: null,
    implied: p * 1.045,
    stale: false,
    observedAt: "2026-12-14T16:00:00.000Z",
  });
  return [q("over", over), q("under", 1 - over)];
}

/** An exchange's contracts with this midpoint and bid-ask spread. */
function contracts(book: string, over: number, line: number, spread: number): Quote[] {
  const q = (side: "over" | "under", p: number): Quote => ({
    book,
    side,
    line,
    sameLine: false,
    american: null,
    decimal: 1 / p,
    contract: p,
    implied: p,
    stale: false,
    observedAt: "2026-12-14T16:00:00.000Z",
  });
  return [q("over", over + spread / 2), q("under", 1 - over + spread / 2)];
}

const OPTS: FairOptions = { method: "multiplicative", weights: { fanduel: 2, draftkings: 2, betmgm: 1, kalshi: 2 }, includeStale: false, allowInterpolation: true };
const at = (quotes: Quote[], line: number, spread = POINTS as typeof POINTS | null) => fairAtLine(fairPoints(quotes, OPTS), line, { allowInterpolation: true, spread });

describe("a stat's spread", () => {
  it("is known only for tested leagues and stats, under any spelling", () => {
    assert.deepEqual(spreadFor("nba", "Pts+Rebs+Asts"), spreadFor("NBA", "pts rebs asts"));
    assert.equal(spreadFor("CFB", "Rush Yards"), null);
    assert.equal(spreadFor("NBA", "Dunks"), null);
    const learned = spreadFor("NBA", "Points", { "NBA|points": 1.2 })!;
    close(learned.c, POINTS.c * 1.2);
    assert.equal(learned.b, POINTS.b);
  });

  it("gives chances that fall as the line rises and fill the whole range", () => {
    for (const [league, stat, mean] of [["NBA", "Points", 24], ["NHL", "Shots On Goal", 2.6], ["NFL", "Rush Yards", 61], ["NFL", "Pass Completions", 22]] as const) {
      const s = spreadFor(league, stat)!;
      let prev = 1;
      for (let line = 0.5; line < mean * 2.5; line += 1) {
        const p = overAt(mean, line, s);
        assert.ok(p <= prev && p > 0 && p < 1, `${stat} ${line}: ${p}`);
        prev = p;
      }
    }
  });

  it("leaves a push out at a whole number, as PrizePicks does", () => {
    const whole = overAt(24, 24, POINTS);
    assert.ok(whole < overAt(24, 23.5, POINTS) && whole > overAt(24, 24.5, POINTS));
  });
});

describe("moving a price to another number", () => {
  it("keeps the price at its own number, and comes back to it", () => {
    assert.equal(moveChance(25.5, 0.54, 25.5, POINTS), 0.54);
    const there = moveChance(25.5, 0.54, 22.5, POINTS);
    close(moveChance(22.5, there, 25.5, POINTS), 0.54, 1e-4);
    close(overAt(impliedMean(25.5, 0.54, POINTS), 25.5, POINTS), 0.54, 1e-6);
  });

  it("is worth about 3 points of chance per point scored, more on small numbers", () => {
    const step = moveChance(25.5, 0.5, 24.5, POINTS) - 0.5;
    assert.ok(step > 0.025 && step < 0.05, `a point: ${step}`);
    const threes = moveChance(2.5, 0.5, 1.5, spreadFor("NBA", "3-PT Made")!) - 0.5;
    assert.ok(threes > 0.15, `a three: ${threes}`);
    // Lower lines help More, higher ones hurt it.
    assert.ok(moveChance(25.5, 0.5, 29.5, POINTS) < 0.4);
  });

  it("adds more error the further a price is moved", () => {
    assert.equal(moveNoise(0), 0);
    const near = distance(25.5, 24.5, POINTS);
    const far = distance(25.5, 17.5, POINTS);
    assert.ok(near > 0 && far > near && moveNoise(far) > moveNoise(near));
  });
});

describe("fair value from other numbers", () => {
  it("prices PrizePicks' number off books that hang another, with less certainty", () => {
    const moved = at([...pair("fanduel", 0.5, 27.5), ...pair("draftkings", 0.5, 27.5)], 25.5)!;
    assert.equal(moved.method, "moved");
    assert.equal(moved.typical, 27.5);
    close(moved.over, moveChance(27.5, 0.5, 25.5, POINTS), 1e-9);
    const exact = at([...pair("fanduel", 0.57, 25.5), ...pair("draftkings", 0.57, 25.5)], 25.5)!;
    assert.equal(exact.method, "exact");
    assert.ok(moved.se > exact.se);
    assert.equal(at(pair("fanduel", 0.5, 27.5), 25.5, null), null, "no tested spread: never moved");
    const off = fairAtLine(fairPoints(pair("fanduel", 0.5, 27.5), OPTS), 25.5, { allowInterpolation: false, spread: POINTS });
    assert.equal(off, null, "switched off in Settings: never moved");
  });

  it("counts a book at the line for more than one moved to it", () => {
    const f = at([...pair("fanduel", 0.5, 25.5), ...pair("draftkings", 0.5, 28.5)], 25.5)!;
    const dk = moveChance(28.5, 0.5, 25.5, POINTS);
    assert.equal(f.method, "exact");
    assert.ok(f.over > 0.5 && f.over < (0.5 + dk) / 2, `${f.over} against ${dk}`);
    // A book hanging two numbers still counts once.
    const twice = at([...pair("fanduel", 0.53, 24.5), ...pair("fanduel", 0.47, 26.5), ...pair("draftkings", 0.5, 24.5), ...pair("draftkings", 0.44, 26.5)], 25.5)!;
    assert.deepEqual(twice.books.sort(), ["draftkings", "fanduel"]);
    assert.ok(twice.over > 0.45 && twice.over < 0.53);
  });

  it("never reaches past what the curve can say", () => {
    const line = 5.5;
    assert.ok(distance(40.5, line, POINTS) > MAX_DISTANCE);
    assert.equal(at(pair("fanduel", 0.5, 40.5), line), null);
  });

  it("gives a wide exchange market little say", () => {
    const tight = at([...pair("fanduel", 0.5, 25.5), ...contracts("kalshi", 0.6, 25.5, 0.02)], 25.5)!;
    const wide = at([...pair("fanduel", 0.5, 25.5), ...contracts("kalshi", 0.6, 25.5, 0.12)], 25.5)!;
    assert.ok(tight.over > 0.545);
    assert.ok(wide.over < 0.51, `wide ${wide.over}`);
  });

  it("names the number most books hang", () => {
    const points = fairPoints([...pair("fanduel", 0.5, 27.5), ...pair("draftkings", 0.52, 27.5), ...pair("betmgm", 0.5, 25.5), ...pair("betmgm", 0.3, 30.5)], OPTS);
    assert.equal(typicalNumber(points), 27.5);
    assert.equal(typicalNumber([]), null);
  });

  it("doubts a book or two putting a standard line past 80%, not three", () => {
    const high = ["fanduel", "draftkings", "betmgm"].map((b) => pair(b, 0.86, 25.5));
    assert.equal(believable(at(high[0]!, 25.5)!), false);
    assert.equal(believable(at([...high[0]!, ...high[1]!], 25.5)!), false);
    assert.equal(believable(at(high.flat(), 25.5)!), true);
  });
});

describe("board rows at other numbers", () => {
  const row = (over: Partial<PropRow>): PropRow => ({
    id: "pp_1",
    league: "NBA",
    player: "Test Player",
    team: "AAA",
    opponent: "BBB",
    stat: "Points",
    period: "Full game",
    line: 25.5,
    tier: "standard",
    canMore: true,
    canLess: true,
    startsAt: null,
    observedAt: null,
    fixtureId: null,
    playerId: null,
    matched: true,
    unmatchedReason: null,
    quotes: [...pair("fanduel", 0.5, 27.5), ...pair("draftkings", 0.5, 27.5)],
    api: { noVig: null, novigFair: null },
    ...over,
  });
  const priced = (over: Partial<PropRow>) => priceRow(row(over), DEFAULT_SETTINGS, FALLBACK_PAYOUTS, Date.parse("2026-12-14T17:00:00Z"));

  it("finds the edge in a line left behind, and prices goblins and demons the same way", () => {
    const p = priced({});
    assert.equal(p.fair!.method, "moved");
    assert.equal(p.bestLeg!.side, "over");
    assert.ok(p.bestLeg!.counted > 0.54 && p.bestLeg!.counted < p.bestLeg!.fair);
    const goblin = priced({ tier: "goblin", line: 21.5, canLess: false });
    assert.ok(goblin.bestLeg!.fair > 0.65);
    assert.equal(goblin.bestLeg!.counted, goblin.bestLeg!.fair);
    assert.equal(goblin.bestLeg!.edge, null);
  });

  it("moves nothing for part of a game, and uses the spread the server learned", () => {
    assert.ok(isFullGame("Full game") && isFullGame("game") && !isFullGame("1H") && !isFullGame("1Q"));
    assert.equal(priced({ period: "1H" }).fair, null);
    assert.equal(priced({ spread: null }).fair, null);
    const wider = priced({ spread: { c: POINTS.c * 1.4, b: POINTS.b } });
    assert.ok(wider.fair!.over < priced({}).fair!.over);
  });
});

describe("lopsided markets", () => {
  it("leaves a normal margin to the usual method", () => {
    close(twoWayOver(0.55, 0.52, "multiplicative"), 0.55 / 1.07);
  });

  it("reads More off the Less price when the book pads More", () => {
    // 0.5 threes at -400 / +200: the margin is 13%, nearly all of it on More.
    const over = 0.8;
    const under = 1 / 3;
    const fair = twoWayOver(over, under, "power");
    close(fair, 1 - under / 1.06);
    assert.ok(fair < 0.7);
    assert.ok(logit(over / (over + under)) > logit(fair));
  });

  it("blends from one to the other between 8 and 10%", () => {
    const f = (margin: number) => twoWayOver(0.7, 0.3 + margin, "multiplicative");
    const plain = (margin: number) => 0.7 / (1 + margin);
    const less = (margin: number) => 1 - (0.3 + margin) / 1.06;
    close(f(0.08), plain(0.08), 1e-9);
    close(f(0.09), (plain(0.09) + less(0.09)) / 2, 1e-9);
    close(f(0.1), less(0.1), 1e-9);
  });
});

describe("stat names", () => {
  it("names every fitted stat the way PrizePicks does", () => {
    for (const { stat } of fittedSpreads()) assert.notEqual(statName(stat), stat, stat);
    assert.equal(statName("3-PT Made"), "3-PT Made");
    assert.equal(statName("Dunks"), "Dunks");
  });
});
