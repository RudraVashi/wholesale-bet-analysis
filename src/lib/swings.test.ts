import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { swingsOf } from "@/lib/swings";

const near = (a: number, b: number, by: number) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);

describe("what a run of entries can do", () => {
  it("plays out the paper's bettor: 55% of even-money bets, 500 of them at 2%", () => {
    const s = swingsOf([{ p: 0.55, pays: 2 }], { entries: 500, stake: 0.02 });
    // Its table: 1.2, 2.5 and 5.1 times the start, a usual worst drop of 24%, 41% in 1 of 20, 2% end below.
    near(s.low, 1.2, 0.12);
    near(s.typical, 2.46, 0.15);
    near(s.high, 5.05, 0.5);
    near(s.drop, 0.24, 0.02);
    near(s.worstDrop, 0.41, 0.03);
    near(s.down, 0.02, 0.01);
  });

  it("grows slower at twice Kelly, and gives the same answer twice", () => {
    const twice = swingsOf([{ p: 0.55, pays: 2 }], { entries: 500, stake: 0.2 });
    assert.ok(twice.typical < 1.2 && twice.worstDrop > 0.9, JSON.stringify(twice));
    assert.deepEqual(swingsOf([{ p: 0.55, pays: 2 }], { entries: 50, stake: 0.02 }), swingsOf([{ p: 0.55, pays: 2 }], { entries: 50, stake: 0.02 }));
  });

  it("expects long dry spells from 3-picks", () => {
    const s = swingsOf([{ p: 0.18, pays: 6 }], { entries: 60, stake: 0.01 });
    assert.ok(s.dry >= 11 && s.dry <= 18, `${s.dry}`);
    assert.ok(s.down > 0.3 && s.down < 0.6, `${s.down}`);
  });
});
