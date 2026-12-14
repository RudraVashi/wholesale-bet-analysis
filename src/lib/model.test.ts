import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chanceAtLine, countChance, distChance, fitStat, historyChance, meanForChance, probOver } from "./model";

const close = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b} (±${tol})`);

describe("stat model", () => {
  it("reads chances off a count curve and a normal curve", () => {
    // Poisson, mean 2: P(X ≥ 2) = 1 − e^-2 (1 + 2).
    close(probOver({ mean: 2, variance: 2, nEff: 20, kind: "count" }, 1.5), 1 - Math.exp(-2) * 3, 1e-9);
    // Normal, mean 20, sd 5: P(X > 20.5) ≈ 0.4602.
    close(probOver({ mean: 20, variance: 25, nEff: 20, kind: "normal" }, 20.5), 0.4602, 1e-3);
    // A whole-number line drops pushes: on a symmetric curve centered on it, 50%.
    close(probOver({ mean: 20, variance: 25, nEff: 20, kind: "normal" }, 20), 0.5, 1e-9);
  });

  it("fits recent games more heavily and picks the right curve", () => {
    const fit = fitStat([10, 10, 10, 0, 0, 0], 2)!;
    assert.ok(fit.mean > 5, "the three newest games weigh more");
    assert.equal(fit.kind, "count");
    assert.equal(fitStat([250.5, 180, 300], 20)!.kind, "normal");
    assert.equal(fitStat([-3, 12, 40, 8], 20)!.kind, "normal", "signed stats like rush yards use the normal curve");
    assert.equal(fitStat([1, 2], 20), null, "too few games");
  });

  it("reads the market's view off one line and applies it at another", () => {
    const fit = fitStat([22, 18, 25, 30, 15, 21, 24, 19, 27, 20, 23, 17], 20)!;
    assert.ok(meanForChance(fit, 21.5, 0.6) > meanForChance(fit, 21.5, 0.55), "a likelier More means a higher average");
    close(chanceAtLine(fit, 21.5, 0.55, 21.5), 0.55, 1e-6);
    const easier = chanceAtLine(fit, 21.5, 0.55, 16.5);
    const harder = chanceAtLine(fit, 21.5, 0.55, 27.5);
    assert.ok(easier > 0.75 && easier < 0.95, `goblin ${easier}`);
    assert.ok(harder > 0.1 && harder < 0.35, `demon ${harder}`);
    const counts = fitStat([7, 9, 6, 8, 10, 5, 8, 7, 9, 6], 20)!;
    assert.ok(chanceAtLine(counts, 7.5, 0.5, 5.5) > 0.7);
  });

  it("blends the curve with the hit count, symmetric for Less", () => {
    const values = [30, 28, 26, 24, 31, 22, 27, 25, 29, 23, 26, 28];
    const minutes = values.map(() => 34);
    const h = historyChance(values, minutes, 24.5)!;
    const c = countChance(values, 24.5);
    const d = distChance(values, minutes, 24.5)!;
    assert.ok(h > Math.min(c, d) - 1e-9 && h < Math.max(c, d) + 1e-9, "between its two parts");
    // Same chance of Less whichever way it's computed.
    close(1 - h, 1 - historyChance(values, minutes, 24.5)!, 1e-12);
    assert.equal(historyChance([], null, 10), null);
  });

  it("raises the average when minutes jump", () => {
    const values = [12, 12, 12, 12, 12, 12, 12, 12, 12, 12];
    const steady = distChance(values, values.map(() => 20), 13.5)!;
    const bigger = distChance(values, [36, 36, 36, 20, 20, 20, 20, 20, 20, 20], 13.5)!;
    assert.ok(bigger > steady + 0.1, `${bigger} vs ${steady}`);
  });
});
