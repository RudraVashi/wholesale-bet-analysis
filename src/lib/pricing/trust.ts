import { invLogit, logit } from "@/lib/pricing/odds";

/**
 * How far to trust a market chance, and the chance the desk counts. Pure and client-safe.
 *
 * Choosing the best-looking lines chooses the ones whose prices erred upward, so each chance
 * gets a noise estimate (how many books, how far apart, at this number or moved to it), and
 * the desk counts the expected true chance given that noise, under a heavy-tailed spread of
 * true chances around 50% (Student t, 3 degrees of freedom).
 *
 * The sizes come from 13,000 closing prices on graded NBA, NFL and NHL props (Nov 26 to Dec 14
 * 2026), each judged by the books left out of it. One book alone said 59.5% where the others
 * said 58.8%; three said 59.5% where the others said 59.2%. Results agree: lines at 57.7% or
 * better, all books in, said 59.5% and hit 60.2% (give or take 1.6) at the books' own number,
 * and said 61.9% and hit 63.2% (1.8) when moved to another one. So the discount is small: near the
 * 2-pick break-even, about half a point for one book, 0.2 for several that agree, and 1 to 2 for a
 * price moved from another number.
 */

/** One book's scatter around the others, log-odds (0.06 to 0.07 measured). */
export const BOOK_SD = 0.06;
/** How many books' worth of belief BOOK_SD carries when pooled with the scatter actually seen. */
const PRIOR_BOOKS = 3;
/** Error every book shares, which more books can't remove. Graded results show no sign of it; kept small, not zero. */
export const COMMON_SD = 0.02;
/** Extra error when the chance is read between two numbers rather than at the line. */
export const INTERP_SD = 0.05;
/** Books copy each other: count at most this many independent opinions. */
const MAX_EFFECTIVE_BOOKS = 4;
/**
 * Spread of true chances around 50% on standard lines, log-odds (Student t scale). PrizePicks'
 * own lines measure 0.09 all told, but the ones worth looking at sit in the tail, and 0.09 took
 * too much off them: on 161 of PrizePicks' numbers read in the last two hours (23 games, Dec 14
 * and 15 2026) the closing prices leaned 23% further from 50% than the counted chance, give or
 * take 13, and 9,368 graded props came out 34% further, give or take 40. At 0.2, the spread on
 * lines left at the number the books opened with, they lean 14% further (15): still careful.
 */
export const PRIOR_SCALE = 0.2;
const PRIOR_DF = 3;

/** One opinion on a line's chance of More: a book, or a source that already averaged `n` books. */
export interface Opinion {
  /** Log-odds of More. */
  y: number;
  /** Weight it carries in the consensus. */
  w: number;
  /** Books behind it (1 for a single book). */
  n?: number;
}

/** Noise in a weighted consensus, as a standard error in log-odds. `extra`: more variance, e.g. from moving prices between numbers. */
export function noiseOf(ops: Opinion[], opts: { interpolated?: boolean; extra?: number } = {}): number {
  const used = ops.filter((o) => Number.isFinite(o.y) && o.w > 0);
  const extra = (opts.interpolated ? INTERP_SD ** 2 : 0) + (opts.extra ?? 0);
  if (used.length === 0) return Math.sqrt(BOOK_SD ** 2 + COMMON_SD ** 2 + extra);
  const W = used.reduce((s, o) => s + o.w, 0);
  const mean = used.reduce((s, o) => s + o.w * o.y, 0) / W;
  const books = used.reduce((s, o) => s + Math.max(1, o.n ?? 1), 0);
  // Scatter seen between opinions, scaled to one book's, pooled with what a book usually
  // shows. K opinions show K - 1 degrees of freedom of it, however many books are behind them.
  const seen = used.reduce((s, o) => s + o.w * (o.y - mean) ** 2, 0) / W;
  const scatter = (PRIOR_BOOKS * BOOK_SD ** 2 + books * seen) / (PRIOR_BOOKS + used.length - 1);
  // Effective number of books: equal weights count fully, a dominant one counts alone.
  const sumSq = used.reduce((s, o) => s + o.w ** 2 / Math.max(1, o.n ?? 1), 0);
  const effective = Math.max(1, Math.min(MAX_EFFECTIVE_BOOKS, (W * W) / sumSq));
  return Math.sqrt(scatter / effective + COMMON_SD ** 2 + extra);
}

/**
 * The chance of More the desk counts on a standard line: the expected true chance given a
 * market chance of `over` with noise `se` (log-odds). Symmetric: Less is one minus it.
 */
export function countedOver(over: number, se: number): number {
  const p = Math.min(0.999, Math.max(0.001, over));
  const key = `${p.toFixed(5)}|${se.toFixed(5)}`;
  const hit = cache.get(key);
  if (hit != null) return hit;
  const value = posteriorOver(p, se);
  if (cache.size > 5000) cache.clear();
  cache.set(key, value);
  return value;
}

/** The board is re-priced every few seconds with mostly the same numbers. */
const cache = new Map<string, number>();

function posteriorOver(p: number, se: number): number {
  const y = logit(p);
  const s = Math.max(1e-4, se);
  const lo = Math.min(y - 8 * s, -8 * PRIOR_SCALE);
  const hi = Math.max(y + 8 * s, 8 * PRIOR_SCALE);
  const steps = 400;
  const h = (hi - lo) / steps;
  const logPost: number[] = [];
  let top = -Infinity;
  for (let i = 0; i <= steps; i += 1) {
    const t = lo + i * h;
    const z = t / PRIOR_SCALE;
    const v = (-(PRIOR_DF + 1) / 2) * Math.log1p((z * z) / PRIOR_DF) - (y - t) ** 2 / (2 * s * s);
    logPost.push(v);
    if (v > top) top = v;
  }
  let mass = 0;
  let moment = 0;
  for (let i = 0; i <= steps; i += 1) {
    const w = Math.exp(logPost[i]! - top);
    mass += w;
    moment += w * (lo + i * h);
  }
  return invLogit(moment / mass);
}

/** Both sides' counted chances. */
export function counted(over: number, se: number): { over: number; under: number } {
  const o = countedOver(over, se);
  return { over: o, under: 1 - o };
}

/**
 * How much of a lean is gone by the time a game starts, for a price from a day to an hour ahead. Measured on
 * PrizePicks' own numbers in 303 NBA games (Oct 20 to Nov 30, 2026: 16,792 lines, each priced as this desk
 * does at the time and again at the start). One book alone is a rough guess early on: it kept 67% of its lean
 * from six hours ahead and 89% from one. Where two agreed, 94% and 98% held. Put to the test on 121 games it
 * hadn't seen (Dec 1 to 20), what's counted here held to within a few points at every hour. These are the
 * shares lost far ahead of the game: by one book's prices, and by several's.
 */
const FADE_ONE = 0.477;
const FADE_FAR = 0.107;
/** Prices this close to the start are as good as the last ones. */
const FADE_FROM_H = 1 / 3;
/** Half of the loss has happened by this long before that. */
const FADE_HALF_H = 2.8;

/** How far along the loss is, `hours` before a game: 0 in the last 20 minutes, towards 1 days ahead. */
export function fadeAt(hours: number): number {
  const h = Math.max(0, hours - FADE_FROM_H);
  return h / (h + FADE_HALF_H);
}

/** The share several books' prices lose far ahead, as the desk ships with it. Later nights move it, by league (see lib/learn). */
export const fadeShipped = FADE_FAR;
/** How sure that is, in the units new nights add up in: what the games behind it would add. Other leagues than the NBA move more quickly. */
export const fadeSure = (league: string): number => (league.toUpperCase() === "NBA" ? 10 : 3);

/** What later nights have made of it, by league. */
export type Fades = Record<string, number>;

/** The share of a lean to count, for prices from `books` books read at `at` on a game starting at `startsAt`. 1 when either time isn't known. */
export function kept(p: { league: string; startsAt: string | null | undefined; at: string | number | null | undefined; books: number }, fades?: Fades | null): number {
  const start = Date.parse(p.startsAt ?? "");
  const read = typeof p.at === "number" ? p.at : Date.parse(p.at ?? "");
  if (!Number.isFinite(start) || !Number.isFinite(read)) return 1;
  const far = p.books < 2 ? FADE_ONE : (fades?.[p.league.toUpperCase()] ?? FADE_FAR);
  return 1 - Math.min(0.9, Math.max(0, far)) * fadeAt((start - read) / 3_600_000);
}

/** A counted chance with only `share` of its lean from 50% (in log-odds). */
export const leaning = (p: number, share: number): number => (share === 1 ? p : invLogit(share * logit(p)));

/**
 * How much of a lean to count when PrizePicks put its number up after the prices were read. The sportsbooks have
 * mostly moved theirs too by then. In 424 NBA games (Oct 20 to Dec 20, 2026), prices 20 to 60 minutes old had 36 to
 * 51% of their lean left at the start where it had, and 82 to 88% where it hadn't: about half as much, before
 * December and in it.
 */
export const EARLY_KEEPS = 0.5;

/**
 * The free list's chance for a goblin or demon no sportsbook prices. It takes a book's margin off by
 * scaling both sides alike, and the margin sits mostly on the unlikely one, so its favorites come out too
 * low. Against 1,610 closing prices (Dec 14 to 20, 2026) its lean from 50% was a tenth short, for goblins
 * and demons both and in both halves of the week. Standard lines are near even, where it makes no difference.
 */
const EVEN_SPLIT = 1.1;
export const sheetAlt = (fair: number): number => leaning(Math.min(0.99, Math.max(0.01, fair)), EVEN_SPLIT);

/**
 * How much of a cheat-sheet chance to believe when no sportsbook prices the line. The sheet
 * lists the day's best-looking props, and most of what makes them look good is error: across
 * 172 NBA and NFL standard lines (Dec 14 2026) the books' closing prices kept 23% of its lean
 * away from 50%, give or take 6, and its 54%+ lines closed at 51%. Next to sportsbook prices
 * it added nothing at all, so it only counts where they're silent. Relearned from later
 * games (see lib/learn).
 */
export const SHEET_LEAN = 0.23;
/** How far a sheet-only chance still sits from the books' close after that, log-odds. */
export const SHEET_SD = 0.155;
/** The surest chance tested: no standard line on the sheet went past it. One that does is more likely a mistake, so it counts as this. */
const SHEET_TOP = 0.66;

/** The chance the desk counts for a standard line only the cheat sheet prices. */
export function sheetCounted(fair: number, lean: number = SHEET_LEAN): number {
  return invLogit(Math.min(1, Math.max(0, lean)) * logit(Math.min(SHEET_TOP, Math.max(1 - SHEET_TOP, fair))));
}

/** Noise as plus-or-minus percentage points around a chance (for display). */
export function noisePoints(chance: number, se: number): number {
  return se * chance * (1 - chance);
}
