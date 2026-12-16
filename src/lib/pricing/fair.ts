import { twoWayOver } from "@/lib/pricing/devig";
import { isCurrent, type FreshAt } from "@/lib/pricing/fresh";
import { distance, MAX_DISTANCE, moveChance, moveNoise, type Spread } from "@/lib/pricing/move";
import { invLogit, logit } from "@/lib/pricing/odds";
import { INTERP_SD, noiseOf } from "@/lib/pricing/trust";
import type { DevigMethod, Quote } from "@/lib/types";
import { isExchange, tradesProps } from "@/lib/types";

/**
 * Fair value from the market: de-vig every venue that prices BOTH sides of a
 * line, move prices at other numbers to this one (see pricing/move), then take a
 * weighted consensus. Sharper venues get more weight; a moved price, a wide
 * exchange market and a price far from the rest get less; prices too old for the
 * game are left out. One-sided prices never set fair value on their own. Polymarket's
 * don't count at all: almost nobody trades props there, and the middle of its bid and ask
 * sat 5 points below the other venues' even with the two only 3 to 6¢ apart, and further
 * the wider they were (72 prices, Dec 14 2026; Kalshi's sat within 2 points, either way).
 */

export interface FairPoint {
  book: string;
  line: number;
  over: number;
  weight: number;
  kind: "two_way" | "exchange_mid";
  /** Overround for books, bid-ask spread for exchanges. */
  margin: number;
  /** Set when the venue hangs another number than the one priced: its chance of More there, moved. */
  moved?: number;
}

export type Confidence = "high" | "medium" | "low";

export interface FairEstimate {
  line: number;
  over: number;
  under: number;
  /**
   * "exact": at least one venue hangs this number. "moved": none does, so their prices were
   * moved to it. "interpolated": read between two numbers (stats with no tested spread).
   */
  method: "exact" | "moved" | "interpolated";
  sources: FairPoint[];
  books: string[];
  confidence: Confidence;
  /**
   * Noise in `over`, as a standard error in log-odds (see pricing/trust): one book, books
   * far apart or a read between two numbers make it larger.
   */
  se: number;
  /** Books whose price sat so far from the rest that the consensus mostly set it aside. */
  outliers: string[];
  /** The number the venues hang (see typicalNumber), when known. */
  typical?: number | null;
}

export interface FairOptions {
  method: DevigMethod;
  weights: Record<string, number>;
  includeStale: boolean;
  /** Use prices at other numbers: moved to the line where the stat's spread is known, read between two numbers elsewhere. */
  allowInterpolation: boolean;
  /** Exchange two-sided spread above this is too thin to call a midpoint. */
  maxExchangeSpread?: number;
  /** Leave out prices whose book was last seen offering them too long ago for this game (see pricing/fresh). */
  fresh?: FreshAt;
}

const DEFAULT_MAX_SPREAD = 0.15;

function quoteKey(q: Quote) {
  return `${q.book}|${q.side}|${q.line}`;
}

/** One price per book, side and line: the most recently observed. */
export function dedupeQuotes(quotes: Quote[]): Quote[] {
  const best = new Map<string, Quote>();
  for (const q of quotes) {
    const k = quoteKey(q);
    const prev = best.get(k);
    if (!prev || (q.observedAt ?? "") > (prev.observedAt ?? "")) best.set(k, q);
  }
  return [...best.values()];
}

export function fairPoints(quotes: Quote[], opts: FairOptions): FairPoint[] {
  const maxSpread = opts.maxExchangeSpread ?? DEFAULT_MAX_SPREAD;
  const usable = dedupeQuotes(quotes).filter(
    (q) => (opts.includeStale || !q.stale) && isCurrent(q.confirmedAt, opts.fresh),
  );
  const groups = new Map<string, { over?: Quote; under?: Quote }>();
  for (const q of usable) {
    const k = `${q.book}|${q.line}`;
    const g = groups.get(k) ?? {};
    g[q.side] = q;
    groups.set(k, g);
  }

  const points: FairPoint[] = [];
  for (const [k, g] of groups) {
    if (!g.over || !g.under) continue;
    const [book, lineRaw] = k.split("|");
    const weight = opts.weights[book!] ?? 1;
    if (!(weight > 0) || !tradesProps(book!)) continue;
    const line = Number(lineRaw);

    if (isExchange(book!) && g.over.contract != null && g.under.contract != null) {
      const spread = g.over.contract + g.under.contract - 1;
      if (spread > maxSpread) continue;
      const over = (g.over.contract + 1 - g.under.contract) / 2;
      if (!(over > 0.02 && over < 0.98)) continue;
      points.push({ book: book!, line, over, weight, kind: "exchange_mid", margin: spread });
      continue;
    }

    const io = g.over.decimal ? 1 / g.over.decimal : g.over.implied;
    const iu = g.under.decimal ? 1 / g.under.decimal : g.under.implied;
    if (io == null || iu == null) continue;
    const margin = io + iu - 1;
    // A negative or absurd margin means the two sides were not quoted together.
    if (margin < -0.02 || margin > 0.25) continue;
    const over = twoWayOver(io, iu, opts.method);
    if (!(over > 0.02 && over < 0.98)) continue;
    points.push({ book: book!, line, over, weight, kind: "two_way", margin });
  }
  return points;
}

/** Prices further than this many robust spreads from the middle start losing weight. */
const HUBER_K = 2.5;
/** The robust spread is never taken below one book's usual scatter (log-odds). */
const MIN_SPREAD = 0.05;
/** A price left with less than this share of its weight counts as an outlier. */
const OUTLIER_TRUST = 0.5;

function weightedMean(ys: number[], ws: number[]): number {
  let w = 0;
  let s = 0;
  for (let i = 0; i < ys.length; i += 1) {
    w += ws[i]!;
    s += ws[i]! * ys[i]!;
  }
  return s / w;
}

function weightedMedian(ys: number[], ws: number[]): number {
  const order = ys.map((y, i) => [y, ws[i]!] as const).sort((a, b) => a[0] - b[0]);
  const half = order.reduce((s, [, w]) => s + w, 0) / 2;
  let acc = 0;
  for (let i = 0; i < order.length; i += 1) {
    acc += order[i]![1];
    if (acc > half + 1e-12) return order[i]![0];
    if (Math.abs(acc - half) <= 1e-12) return (order[i]![0] + (order[i + 1]?.[0] ?? order[i]![0])) / 2;
  }
  return order[order.length - 1]![0];
}

/** One book's usual scatter at its own number, log-odds: what a moved price's extra error is weighed against. */
const BOOK_SCATTER = 0.05;
/** Exchange bid-ask spreads up to this are as good as a book's price. */
const TIGHT_SPREAD = 0.03;
/**
 * Error a wider exchange market adds, per point of spread past TIGHT_SPREAD. Against the books' close (Dec 14 2026),
 * Kalshi midpoints 1 to 4 cents wide were 0.06 off in log-odds; Polymarket's (no longer counted), 10 to 15 wide, 0.5.
 */
const WIDE_SPREAD_ERROR = 0.8;

/** A price standing for the line being priced: its own number's, or another number's moved to it. */
interface Placed {
  point: FairPoint;
  y: number;
  /** Weight left after a move or a wide exchange market. */
  w: number;
  /** Error from the move, shared by every price moved the same way; and from the exchange's spread, its own. */
  moveSd: number;
  wideSd: number;
}

function place(p: FairPoint, line: number, spread: Spread | null, share: number): Placed {
  const d = p.line === line || !spread ? 0 : distance(p.line, line, spread);
  const over = d > 0 ? moveChance(p.line, p.over, line, spread!) : p.over;
  const moveSd = moveNoise(d);
  const wideSd =
    p.kind === "exchange_mid" ? (WIDE_SPREAD_ERROR * Math.max(0, p.margin - TIGHT_SPREAD)) / (p.over * (1 - p.over)) : 0;
  const keep = BOOK_SCATTER ** 2 / (BOOK_SCATTER ** 2 + moveSd ** 2 + wideSd ** 2);
  return { point: d > 0 ? { ...p, moved: over } : p, y: logit(over), w: p.weight * share * keep, moveSd, wideSd };
}

/**
 * Each venue's say on one line: its price at that number, or its nearest numbers on either
 * side moved to it (together they count once, however many numbers it hangs).
 */
function placeAll(points: FairPoint[], line: number, spread: Spread | null): Placed[] {
  const byBook = new Map<string, FairPoint[]>();
  for (const p of points) byBook.set(p.book, [...(byBook.get(p.book) ?? []), p]);
  const out: Placed[] = [];
  for (const own of byBook.values()) {
    const at = own.filter((p) => p.line === line);
    if (at.length || !spread) {
      for (const p of at) out.push(place(p, line, spread, 1));
      continue;
    }
    const below = own.filter((p) => p.line < line).sort((a, b) => b.line - a.line)[0];
    const above = own.filter((p) => p.line > line).sort((a, b) => a.line - b.line)[0];
    const near = [below, above].filter((p): p is FairPoint => p != null && distance(p.line, line, spread) <= MAX_DISTANCE);
    for (const p of near) out.push(place(p, line, spread, 1 / near.length));
  }
  return out;
}

/** The number the venues hang: the weighted middle of each one's own number (its closest to even, when it hangs several). */
export function typicalNumber(points: FairPoint[]): number | null {
  const main = new Map<string, FairPoint>();
  for (const p of points) {
    if (p.kind === "exchange_mid" && p.margin > TIGHT_SPREAD) continue;
    const prev = main.get(p.book);
    if (!prev || Math.abs(p.over - 0.5) < Math.abs(prev.over - 0.5)) main.set(p.book, p);
  }
  const order = [...main.values()].sort((a, b) => a.line - b.line);
  const half = order.reduce((s, p) => s + p.weight, 0) / 2;
  let acc = 0;
  for (const p of order) {
    acc += p.weight;
    if (acc >= half - 1e-12) return p.line;
  }
  return null;
}

interface Consensus {
  /** Log-odds of More. */
  y: number;
  /** Share of its weight each price keeps (1 unless it sits far from the rest). */
  trust: number[];
  se: number;
}

/**
 * Weighted log-odds consensus that one stray price can't drag. With three or more prices,
 * one far from the rest (a book that hasn't moved, a mismatched market) keeps less of its
 * weight the further out it sits: Huber weights around the weighted median, on a robust
 * spread. Two prices can't say which one is off, so they're simply averaged. A moved price
 * or a wide exchange market is expected to sit further out, so it's judged more loosely.
 */
function consensus(placed: Placed[]): Consensus {
  const ys = placed.map((p) => p.y);
  const ws = placed.map((p) => p.w);
  const own = placed.map((p) => p.moveSd ** 2 + p.wideSd ** 2);
  const trust = placed.map(() => 1);
  let y = weightedMean(ys, ws);
  if (placed.length >= 3) {
    y = weightedMedian(ys, ws);
    const spread = Math.max(MIN_SPREAD, 1.4826 * weightedMedian(ys.map((v) => Math.abs(v - y)), ws));
    for (let iter = 0; iter < 50; iter += 1) {
      for (let i = 0; i < ys.length; i += 1) {
        const r = Math.abs(ys[i]! - y) / Math.sqrt(spread ** 2 + own[i]!);
        trust[i] = r <= HUBER_K ? 1 : HUBER_K / r;
      }
      const next = weightedMean(ys, ws.map((w, i) => w * trust[i]!));
      const done = Math.abs(next - y) < 1e-10;
      y = next;
      if (done) break;
    }
  }
  const kept = ws.map((w, i) => w * trust[i]!);
  const total = kept.reduce((s, w) => s + w, 0);
  // Moved prices lean on the same curve, so they err together; each exchange's spread is its own.
  const moveSd = kept.reduce((s, w, i) => s + w * placed[i]!.moveSd, 0) / total;
  const wideVar = kept.reduce((s, w, i) => s + (w * placed[i]!.wideSd) ** 2, 0) / total ** 2;
  const se = noiseOf(
    ys.map((v, i) => ({ y: v, w: kept[i]! })),
    { extra: moveSd ** 2 + wideVar },
  );
  return { y, trust, se };
}

const outliersOf = (placed: Placed[], trust: number[]) =>
  [...new Set(placed.filter((_, i) => trust[i]! < OUTLIER_TRUST).map((p) => p.point.book))];

function confidenceFor(points: FairPoint[], interpolated: boolean): Confidence {
  const books = new Set(points.map((p) => p.book));
  const weight = [...books].reduce(
    (s, b) => s + Math.max(...points.filter((p) => p.book === b).map((p) => p.weight)),
    0,
  );
  const hasExchange = points.some((p) => p.kind === "exchange_mid");
  let level: Confidence =
    books.size >= 3 || (books.size >= 2 && hasExchange) || weight >= 4
      ? "high"
      : books.size >= 2 || weight >= 2
        ? "medium"
        : "low";
  if (interpolated) level = level === "high" ? "medium" : "low";
  return level;
}

/** A standard line priced outside these by one or two books is more likely a mismatched market than an edge. */
const BELIEVABLE: [number, number] = [0.2, 0.8];

/**
 * Whether a standard line's price can be believed. PrizePicks sets these lines near 50%, so a
 * book or two putting one past 80% usually hangs a different market, or one the desk matched
 * wrongly. Three or more saying so is news.
 */
export function believable(fair: FairEstimate): boolean {
  return fair.books.length >= 3 || (fair.over >= BELIEVABLE[0] && fair.over <= BELIEVABLE[1]);
}

/** Prices moved further than this (standard deviations) lower the confidence shown. */
const FAR_MOVE = 0.35;

/**
 * Fair probability at `line`. With the stat's `spread`, every venue counts: prices at the
 * line as they are, prices at other numbers moved to it for less weight. Without one, only
 * prices at the line count, or else it's read (in log-odds) between the nearest priced lines
 * on either side, never past the ladder.
 */
export function fairAtLine(
  points: FairPoint[],
  line: number,
  opts: Pick<FairOptions, "allowInterpolation"> & { spread?: Spread | null },
): FairEstimate | null {
  if (points.length === 0) return null;
  const spread = opts.allowInterpolation ? (opts.spread ?? null) : null;
  const placed = placeAll(points, line, spread);
  if (placed.length > 0) {
    const c = consensus(placed);
    const over = invLogit(c.y);
    const exact = placed.some((p) => p.moveSd === 0);
    const sources = placed.map((p) => p.point);
    return {
      line,
      over,
      under: 1 - over,
      method: exact ? "exact" : "moved",
      sources,
      books: [...new Set(sources.map((p) => p.book))],
      confidence: confidenceFor(sources, !exact && placed.every((p) => distance(p.point.line, line, spread!) > FAR_MOVE)),
      se: c.se,
      outliers: outliersOf(placed, c.trust),
      typical: typicalNumber(points),
    };
  }
  if (!opts.allowInterpolation || spread) return null;

  const byLine = new Map<number, FairPoint[]>();
  for (const p of points) byLine.set(p.line, [...(byLine.get(p.line) ?? []), p]);
  const ladder = [...byLine.entries()]
    .map(([l, ps]) => {
      const at = ps.map((p) => place(p, l, null, 1));
      const c = consensus(at);
      return { line: l, over: invLogit(c.y), points: ps, at, c };
    })
    .sort((a, b) => a.line - b.line);
  const lo = [...ladder].reverse().find((r) => r.line < line);
  const hi = ladder.find((r) => r.line > line);
  if (!lo || !hi) return null;
  const gap = hi.line - lo.line;
  if (gap > Math.max(2, line * 0.25)) return null;
  // P(over) must fall as the line rises; a crossed ladder is not usable.
  if (hi.over > lo.over) return null;

  let over: number;
  // Both neighbours' noise carries over; books quoting both numbers err the same way, so it adds up in full.
  let se: number;
  if (Number.isInteger(line) && lo.line === line - 0.5 && hi.line === line + 0.5) {
    // Whole-number line between half-point neighbours: an exact hit is a push,
    // so P(over | no push) = P(X ≥ L+1) / (P(X ≥ L+1) + P(X ≤ L−1)). Exact, no interpolation needed.
    over = hi.over / (hi.over + (1 - lo.over));
    se = (lo.c.se + hi.c.se) / 2;
  } else {
    const t = (line - lo.line) / gap;
    over = invLogit((1 - t) * logit(lo.over) + t * logit(hi.over));
    se = Math.sqrt(((1 - t) * lo.c.se + t * hi.c.se) ** 2 + INTERP_SD ** 2);
  }
  const sources = [...lo.points, ...hi.points];
  return {
    line,
    over,
    under: 1 - over,
    method: "interpolated",
    sources,
    books: [...new Set(sources.map((p) => p.book))],
    confidence: confidenceFor(sources, true),
    se,
    outliers: [...new Set([...outliersOf(lo.at, lo.c.trust), ...outliersOf(hi.at, hi.c.trust)])],
  };
}
