import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bothHit, bvn, correlatedHitDistribution, normCdf, normInv, orthant } from "@/lib/mvn";
import { hitDistribution } from "@/lib/pricing/pickem";

const close = (a: number, b: number, tol: number, msg?: string) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ""} ${a} vs ${b}`);

describe("normal distribution", () => {
  it("matches known values", () => {
    close(normCdf(0), 0.5, 1e-15);
    close(normCdf(1.959963984540054), 0.975, 1e-12);
    close(normCdf(-3), 0.0013498980316301, 1e-13);
  });
  it("inverts its CDF", () => {
    for (const p of [1e-10, 0.001, 0.02, 0.3, 0.5, 0.577, 0.9, 0.999]) close(normCdf(normInv(p)), p, p * 1e-10 + 1e-15, `p=${p}`);
  });
});

describe("orthant probabilities", () => {
  it("bivariate matches the closed form at the origin", () => {
    for (const r of [-0.8, -0.3, 0, 0.25, 0.6, 0.9]) close(bvn(0, 0, r), 0.25 + Math.asin(r) / (2 * Math.PI), 1e-12, `rho=${r}`);
  });
  it("bivariate is independent at rho 0 and symmetric", () => {
    close(bvn(0.3, -0.7, 0), normCdf(0.3) * normCdf(-0.7), 1e-15);
    close(bvn(0.3, -0.7, 0.4), bvn(-0.7, 0.3, 0.4), 1e-14);
  });
  it("trivariate matches the closed form at the origin", () => {
    const r12 = 0.3, r13 = -0.2, r23 = 0.5;
    const want = 1 / 8 + (Math.asin(r12) + Math.asin(r13) + Math.asin(r23)) / (4 * Math.PI);
    close(orthant([0, 0, 0], [[1, r12, r13], [r12, 1, r23], [r13, r23, 1]]), want, 1e-6);
  });
  it("equicorrelated one-half at the origin is 1/(m+1)", () => {
    for (const m of [3, 4, 5]) {
      const R = Array.from({ length: m }, (_, i) => Array.from({ length: m }, (_, j) => (i === j ? 1 : 0.5)));
      close(orthant(new Array(m).fill(0), R), 1 / (m + 1), 2e-3, `m=${m}`);
    }
  });
});

describe("hit distribution with correlation", () => {
  const probs = [0.56, 0.58, 0.55];
  it("is the independent one when nothing moves together", () => {
    const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    correlatedHitDistribution(probs, I).forEach((v, k) => close(v, hitDistribution(probs)[k]!, 1e-15));
  });
  it("keeps each leg's own chance and sums to one", () => {
    const R = [[1, 0.35, 0], [0.35, 1, 0], [0, 0, 1]];
    const d = correlatedHitDistribution(probs, R);
    close(d.reduce((a, v) => a + v, 0), 1, 1e-12);
    // Expected hits = sum of the legs' chances, whatever the correlation.
    close(d.reduce((a, v, k) => a + v * k, 0), probs.reduce((a, v) => a + v, 0), 1e-9);
  });
  it("makes all-hit likelier when legs move together, and less likely when they don't", () => {
    const indep = probs.reduce((a, p) => a * p, 1);
    const up = correlatedHitDistribution(probs, [[1, 0.4, 0.3], [0.4, 1, 0.2], [0.3, 0.2, 1]]);
    const down = correlatedHitDistribution(probs, [[1, -0.3, 0], [-0.3, 1, 0], [0, 0, 1]]);
    assert.ok(up[3]! > indep + 0.03, `${up[3]} vs ${indep}`);
    assert.ok(down[3]! < indep - 0.02, `${down[3]} vs ${indep}`);
  });
  it("prices a pair the same way bothHit does", () => {
    const d = correlatedHitDistribution([0.56, 0.6], [[1, 0.25], [0.25, 1]]);
    close(d[2]!, bothHit(0.56, 0.6, 0.25), 1e-12);
  });
});
