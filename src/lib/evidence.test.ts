import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { averageOf, barFor, brierOf, logLossOf, oddsOfHits, picksToProve, scoresOf, skillOver } from "@/lib/evidence";

const near = (a: number, b: number, by: number) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);

describe("grading chances", () => {
  it("scores the paper's table", () => {
    near(brierOf(0.8, true), 0.04, 1e-9);
    near(brierOf(0.5, false), 0.25, 1e-9);
    near(brierOf(0.99, false), 0.98, 0.001);
    near(logLossOf(0.8, true), 0.223, 0.001);
    near(logLossOf(0.5, true), 0.693, 0.001);
    near(logLossOf(0.99, false), 4.605, 0.001);
  });

  it("compares a forecaster with the market", () => {
    const own = scoresOf([{ p: 0.6, hit: true }, { p: 0.6, hit: true }, { p: 0.6, hit: false }])!;
    near(own.brier, (0.16 + 0.16 + 0.36) / 3, 1e-9);
    assert.ok(skillOver(own.brier, 0.25) > 0);
    assert.ok(skillOver(0.26, 0.25) < 0);
    assert.equal(scoresOf([]), null);
  });
});

describe("how much a record proves", () => {
  it("needs the paper's number of trades", () => {
    // Its table: 1 point needs about 11,000, 5 points about 440, at a spread of 0.45 a trade.
    const p = (1 - Math.sqrt(1 - 4 * 0.45 ** 2)) / 2;
    near(picksToProve(0.01, p)!, 11_000, 60);
    near(picksToProve(0.05, p)!, 440, 3);
    assert.equal(picksToProve(0), null);
    assert.equal(picksToProve(-0.02), null);
  });

  it("works the paper's closing-price example", () => {
    // 200 trades averaging 2.1 points with a spread of 6: t is 4.9.
    const items = Array.from({ length: 200 }, (_, i) => ({ x: 0.021 + (i % 2 ? 0.06 : -0.06), group: String(i) }));
    near(averageOf(items)!.t, 4.9, 0.1);
  });

  it("counts everything from one game as one test", () => {
    const xs = [0.4, -0.6, 0.4, 0.4, -0.6, 0.4, -0.6, 0.4];
    const apart = averageOf(xs.map((x, i) => ({ x, group: `g${i}` })))!;
    // The same picks, each one four times over in its own game: no more is known than before.
    const together = averageOf(xs.flatMap((x, i) => Array.from({ length: 4 }, () => ({ x, group: `g${i}` }))))!;
    near(together.t, apart.t, 1e-9);
    assert.equal(together.n, 32);
    assert.equal(averageOf(xs.map((x) => ({ x, group: "one" })))!.t, 0);
    assert.equal(averageOf([]), null);
  });

  it("says how often luck does this", () => {
    // Four 3-pick entries at 17.6% each, none hit: that happens about 46 times in 100.
    near(oddsOfHits([0.176, 0.176, 0.176, 0.176], 0).orFewer, 0.461, 0.001);
    const even = oddsOfHits(Array(10).fill(0.5), 5);
    near(even.orMore, 0.623, 0.001);
    near(even.orFewer, 0.623, 0.001);
    assert.equal(oddsOfHits([], 0).orMore, 1);
  });

  it("raises the bar when many groups are compared", () => {
    near(barFor(1), 1.96, 0.001);
    near(barFor(10), 2.807, 0.002);
    // The paper: 100 tests ask for about 3.5.
    near(barFor(100), 3.48, 0.01);
  });
});
