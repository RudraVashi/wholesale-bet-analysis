/**
 * What a run of entries can do to a budget, with the chances exactly right. Even a real edge gives wild
 * paths, so this plays the same stretch thousands of times and says what's usual and what's bad luck
 * ("How to Use Statistics to Win on Prediction Markets", section 10: decide the largest drop you can accept
 * before you play). Pure, and the same every time it's asked.
 */

export interface Outcome {
  p: number;
  /** What comes back per $1 played: 6 for a 3-pick that hits, 0 for a miss. */
  pays: number;
}

export interface Swings {
  /** What's left of the budget (1 = where it started): unlucky (1 in 20 do worse), typical, lucky (1 in 20 do better). */
  low: number;
  typical: number;
  high: number;
  /** The deepest drop from a high point along the way: the usual one, and one in 20. A share of that high point. */
  drop: number;
  worstDrop: number;
  /** Share of runs that end below where they started. */
  down: number;
  /** The longest stretch without a winning entry in a typical run. */
  dry: number;
}

/** A small repeatable generator (mulberry32), so the same question gets the same answer. */
function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const at = (sorted: number[], share: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(share * (sorted.length - 1))))]!;

/** Plays `entries` of them, each with `stake` of what's left, `runs` times over. */
export function swingsOf(outcomes: Outcome[], { entries, stake, runs = 4000, seed = 7 }: { entries: number; stake: number; runs?: number; seed?: number }): Swings {
  const roll = dice(seed);
  const ends: number[] = [];
  const drops: number[] = [];
  const dries: number[] = [];
  for (let r = 0; r < runs; r += 1) {
    let left = 1;
    let top = 1;
    let drop = 0;
    let dry = 0;
    let longest = 0;
    for (let i = 0; i < entries; i += 1) {
      let x = roll();
      let pays = 0;
      for (const o of outcomes) {
        if (x < o.p) {
          pays = o.pays;
          break;
        }
        x -= o.p;
      }
      left *= 1 + stake * (pays - 1);
      top = Math.max(top, left);
      drop = Math.max(drop, 1 - left / top);
      dry = pays > 1 ? 0 : dry + 1;
      longest = Math.max(longest, dry);
    }
    ends.push(left);
    drops.push(drop);
    dries.push(longest);
  }
  const by = (xs: number[]) => [...xs].sort((a, b) => a - b);
  const [e, d, n] = [by(ends), by(drops), by(dries)];
  return { low: at(e, 0.05), typical: at(e, 0.5), high: at(e, 0.95), drop: at(d, 0.5), worstDrop: at(d, 0.95), down: ends.filter((x) => x < 1).length / runs, dry: at(n, 0.5) };
}
