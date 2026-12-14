/**
 * Normal and multivariate-normal probabilities, for pricing legs that move
 * together. Each leg is a latent normal variable that "hits" below its own
 * threshold (so its chance is exactly the market's), and the legs' latent
 * variables share a correlation matrix (a Gaussian copula). Pure and
 * deterministic: the same inputs always give the same numbers.
 */

const SQRT_2PI = Math.sqrt(2 * Math.PI);

/** Standard normal CDF, double precision (Hart 1968, as given by West 2005). */
export function normCdf(x: number): number {
  const a = Math.abs(x);
  let c: number;
  if (a > 37) c = 0;
  else {
    const e = Math.exp((-a * a) / 2);
    if (a < 7.07106781186547) {
      let b = 3.52624965998911e-2 * a + 0.700383064443688;
      b = b * a + 6.37396220353165;
      b = b * a + 33.912866078383;
      b = b * a + 112.079291497871;
      b = b * a + 221.213596169931;
      b = b * a + 220.206867912376;
      c = e * b;
      b = 8.83883476483184e-2 * a + 1.75566716318264;
      b = b * a + 16.064177579207;
      b = b * a + 86.7807322029461;
      b = b * a + 296.564248779674;
      b = b * a + 637.333633378831;
      b = b * a + 793.826512519948;
      b = b * a + 440.413735824752;
      c /= b;
    } else {
      let b = a + 0.65;
      b = a + 4 / b;
      b = a + 3 / b;
      b = a + 2 / b;
      b = a + 1 / b;
      c = e / b / 2.506628274631;
    }
  }
  return x > 0 ? 1 - c : c;
}

/** Standard normal quantile (Acklam's approximation plus one Halley step: about 1e-15). */
export function normInv(p: number): number {
  if (!(p > 0)) return -Infinity;
  if (!(p < 1)) return Infinity;
  const plow = 0.02425;
  let x: number;
  if (p < plow) {
    const q = Math.sqrt(-2 * Math.log(p));
    x =
      (((((-7.784894002430293e-3 * q - 3.223964580411365e-1) * q - 2.400758277161838) * q - 2.549732539343734) * q + 4.374664141464968) * q +
        2.938163982698783) /
      ((((7.784695709041462e-3 * q + 3.224671290700398e-1) * q + 2.445134137142996) * q + 3.754408661907416) * q + 1);
  } else if (p <= 1 - plow) {
    const q = p - 0.5;
    const r = q * q;
    x =
      ((((((-3.969683028665376e1 * r + 2.209460984245205e2) * r - 2.759285104469687e2) * r + 1.38357751867269e2) * r - 3.066479806614716e1) * r +
        2.506628277459239) *
        q) /
      (((((-5.447609879822406e1 * r + 1.615858368580409e2) * r - 1.556989798598866e2) * r + 6.680131188771972e1) * r - 1.328068155288572e1) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x =
      -(
        (((((-7.784894002430293e-3 * q - 3.223964580411365e-1) * q - 2.400758277161838) * q - 2.549732539343734) * q + 4.374664141464968) * q +
          2.938163982698783) /
        ((((7.784695709041462e-3 * q + 3.224671290700398e-1) * q + 2.445134137142996) * q + 3.754408661907416) * q + 1)
      );
  }
  // One Halley step against the precise CDF.
  const e = normCdf(x) - p;
  const u = e * SQRT_2PI * Math.exp((x * x) / 2);
  return x - u / (1 + (x * u) / 2);
}

// ---------------------------------------------------------------------------
// Gauss-Legendre rules on [0, 1], cached by size.

const RULES = new Map<number, { x: Float64Array; w: Float64Array }>();

export function gaussLegendre(n: number): { x: Float64Array; w: Float64Array } {
  const hit = RULES.get(n);
  if (hit) return hit;
  const x = new Float64Array(n);
  const w = new Float64Array(n);
  const m = Math.floor((n + 1) / 2);
  for (let i = 0; i < m; i++) {
    let z = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5));
    let pp = 0;
    for (let iter = 0; iter < 100; iter++) {
      let p1 = 1;
      let p2 = 0;
      for (let j = 1; j <= n; j++) {
        const p3 = p2;
        p2 = p1;
        p1 = ((2 * j - 1) * z * p2 - (j - 1) * p3) / j;
      }
      pp = (n * (z * p1 - p2)) / (z * z - 1);
      const z1 = z;
      z = z1 - p1 / pp;
      if (Math.abs(z - z1) < 1e-15) break;
    }
    // Map [-1, 1] to [0, 1].
    x[i] = (1 - z) / 2;
    x[n - 1 - i] = (1 + z) / 2;
    const wi = 1 / ((1 - z * z) * pp * pp);
    w[i] = wi;
    w[n - 1 - i] = wi;
  }
  const rule = { x, w };
  RULES.set(n, rule);
  return rule;
}

// ---------------------------------------------------------------------------
// Bivariate: Plackett's formula, a smooth one-dimensional integral over the correlation.

/** P(X ≤ h, Y ≤ k) for standard normals with correlation rho (|rho| ≤ 0.95). */
export function bvn(h: number, k: number, rho: number): number {
  const r = Math.max(-0.95, Math.min(0.95, rho));
  const base = normCdf(h) * normCdf(k);
  if (r === 0 || !Number.isFinite(h) || !Number.isFinite(k)) {
    if (h === -Infinity || k === -Infinity) return 0;
    if (h === Infinity) return normCdf(k);
    if (k === Infinity) return normCdf(h);
    return base;
  }
  const top = Math.asin(r);
  const { x, w } = gaussLegendre(24);
  let s = 0;
  for (let i = 0; i < x.length; i++) {
    const t = top * x[i]!;
    const sn = Math.sin(t);
    const cs2 = 1 - sn * sn;
    s += w[i]! * Math.exp(-(h * h - 2 * h * k * sn + k * k) / (2 * cs2));
  }
  return Math.min(1, Math.max(0, base + (s * top) / (2 * Math.PI)));
}

// ---------------------------------------------------------------------------
// Any dimension: integrate the earlier legs' latent values one by one
// (Gauss-Legendre over each one's range; the normal density makes the
// integrand smooth), with the exact bivariate formula for the last two.

/** Lower Cholesky factor, or null when the matrix isn't positive definite. */
export function cholesky(R: number[][]): number[][] | null {
  const n = R.length;
  const L = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = R[i]![j]!;
      for (let k = 0; k < j; k++) s -= L[i]![k]! * L[j]![k]!;
      if (i === j) {
        if (s <= 1e-10) return null;
        L[i]![i] = Math.sqrt(s);
      } else L[i]![j] = s / L[j]![j]!;
    }
  }
  return L;
}

/** Shrinks off-diagonal correlations toward zero until the matrix is positive definite. */
export function positiveDefinite(R: number[][]): { R: number[][]; L: number[][] } {
  let M = R.map((row) => [...row]);
  for (let tries = 0; tries < 40; tries++) {
    const L = cholesky(M);
    if (L) return { R: M, L };
    M = M.map((row, i) => row.map((v, j) => (i === j ? 1 : v * 0.9)));
  }
  const I = R.map((row, i) => row.map((_, j) => (i === j ? 1 : 0)));
  return { R: I, L: I };
}

/** Points per integrated dimension, by number of legs (m − 2 dimensions are integrated). */
const POINTS_PER_DIM: Record<number, number> = { 3: 64, 4: 32, 5: 16, 6: 13 };
/** Latent values beyond ±9 carry under 1e-18 of probability. */
const LOW = 9;

/** P(X_i ≤ b_i for every i), X ~ N(0, R) with unit variances. */
export function orthant(b: number[], R: number[][]): number {
  const m = b.length;
  if (m === 0) return 1;
  if (b.some((v) => v === -Infinity)) return 0;
  if (m === 1) return normCdf(b[0]!);
  if (m === 2) return bvn(b[0]!, b[1]!, R[0]![1]!);
  const { L } = positiveDefinite(R);
  const dims = m - 2;
  const { x, w } = gaussLegendre(POINTS_PER_DIM[m] ?? 6);
  // The last two legs given the earlier ones: a bivariate normal.
  const a = m - 2;
  const c = m - 1;
  const s1 = L[a]![a]!;
  const s2 = Math.sqrt(L[c]![a]! * L[c]![a]! + L[c]![c]! * L[c]![c]!);
  const rho = L[c]![a]! / s2;
  const y = new Array<number>(dims).fill(0);
  // Integrate each earlier leg's latent value over (-LOW, its upper limit], nested.
  const level = (i: number): number => {
    if (i === dims) {
      let mu1 = 0;
      let mu2 = 0;
      for (let j = 0; j < dims; j++) {
        mu1 += L[a]![j]! * y[j]!;
        mu2 += L[c]![j]! * y[j]!;
      }
      return bvn((b[a]! - mu1) / s1, (b[c]! - mu2) / s2, rho);
    }
    let s = 0;
    for (let j = 0; j < i; j++) s += L[i]![j]! * y[j]!;
    const upper = Math.min(LOW, (b[i]! - s) / L[i]![i]!);
    if (upper <= -LOW) return 0;
    const span = upper + LOW;
    let total = 0;
    for (let k = 0; k < x.length; k++) {
      const v = -LOW + span * x[k]!;
      y[i] = v;
      total += w[k]! * Math.exp((-v * v) / 2) * level(i + 1);
    }
    return (total * span) / SQRT_2PI;
  };
  return Math.min(1, Math.max(0, level(0)));
}

// ---------------------------------------------------------------------------
// Legs that move together.

/**
 * P(exactly k legs hit), k = 0..n, when leg i hits with chance probs[i] and
 * the legs' latent variables have correlation R. Legs with no correlation to
 * the rest are independent, so the work splits by group and is convolved.
 */
export function correlatedHitDistribution(probs: number[], R: number[][]): number[] {
  const n = probs.length;
  const parent = probs.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (Math.abs(R[i]?.[j] ?? 0) > 1e-9) parent[find(i)] = find(j);
  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const g = find(i);
    groups.set(g, [...(groups.get(g) ?? []), i]);
  }
  let dist = [1];
  for (const legs of groups.values()) dist = convolve(dist, groupDistribution(legs.map((i) => probs[i]!), legs.map((i) => legs.map((j) => (i === j ? 1 : R[i]![j]!)))));
  return dist;
}

function convolve(a: number[], b: number[]): number[] {
  const out = new Array<number>(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) out[i + j]! += a[i]! * b[j]!;
  return out;
}

const binom = (n: number, k: number) => {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
};

/**
 * Hit counts for legs that move together. T_j adds up the chance that every
 * leg of each j-leg subset hits (small subsets are cheap and exact), and
 * inclusion-exclusion turns those sums into P(exactly k hit):
 * P(k) = Σ_{j≥k} (−1)^{j−k} C(j, k) T_j.
 */
function groupDistribution(probs: number[], R: number[][]): number[] {
  const m = probs.length;
  if (m === 1) return [1 - probs[0]!, probs[0]!];
  const z = probs.map((p) => normInv(Math.min(1 - 1e-9, Math.max(1e-9, p))));
  const T = new Array<number>(m + 1).fill(0);
  T[0] = 1;
  for (let mask = 1; mask < 1 << m; mask++) {
    const legs: number[] = [];
    for (let i = 0; i < m; i++) if ((mask >> i) & 1) legs.push(i);
    T[legs.length]! += orthant(
      legs.map((i) => z[i]!),
      legs.map((i) => legs.map((j) => (i === j ? 1 : R[i]![j]!))),
    );
  }
  const dist = new Array<number>(m + 1).fill(0).map((_, k) => {
    let s = 0;
    for (let j = k; j <= m; j++) s += ((j - k) % 2 ? -1 : 1) * binom(j, k) * T[j]!;
    return Math.max(0, s);
  });
  const total = dist.reduce((a, v) => a + v, 0);
  return total > 0 ? dist.map((v) => v / total) : dist;
}

/** Chance two legs both hit, given each one's chance and their correlation. */
export function bothHit(pa: number, pb: number, rho: number): number {
  const z = (p: number) => normInv(Math.min(1 - 1e-9, Math.max(1e-9, p)));
  return bvn(z(pa), z(pb), rho);
}
