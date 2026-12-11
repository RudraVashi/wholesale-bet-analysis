import { devig } from "@/lib/pricing/devig";
import { invLogit, logit } from "@/lib/pricing/odds";
import type { DevigMethod, Quote } from "@/lib/types";
import { isExchange } from "@/lib/types";

/**
 * Fair value from the market: de-vig every venue that prices BOTH sides of a
 * line, then take a weighted consensus. Sharper venues get more weight.
 * One-sided prices never set fair value on their own.
 */

export interface FairPoint {
  book: string;
  line: number;
  over: number;
  weight: number;
  kind: "two_way" | "exchange_mid";
  /** Overround for books, bid-ask spread for exchanges. */
  margin: number;
}

export type Confidence = "high" | "medium" | "low";

export interface FairEstimate {
  line: number;
  over: number;
  under: number;
  method: "exact" | "interpolated";
  sources: FairPoint[];
  books: string[];
  confidence: Confidence;
}

export interface FairOptions {
  method: DevigMethod;
  weights: Record<string, number>;
  includeStale: boolean;
  allowInterpolation: boolean;
  /** Exchange two-sided spread above this is too thin to call a midpoint. */
  maxExchangeSpread?: number;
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
  const usable = dedupeQuotes(quotes).filter((q) => opts.includeStale || !q.stale);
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
    if (!(weight > 0)) continue;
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
    const [over] = devig([io, iu], opts.method);
    if (over == null || !(over > 0.02 && over < 0.98)) continue;
    points.push({ book: book!, line, over, weight, kind: "two_way", margin });
  }
  return points;
}

function weightedOver(points: FairPoint[]): number {
  let w = 0;
  let s = 0;
  for (const p of points) {
    w += p.weight;
    s += p.weight * logit(p.over);
  }
  return invLogit(s / w);
}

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

/**
 * Fair probability at `line`. Uses exact-line prices when any venue has them;
 * otherwise interpolates (in log-odds) between the nearest priced lines on
 * either side, never extrapolating past the ladder.
 */
export function fairAtLine(
  points: FairPoint[],
  line: number,
  opts: Pick<FairOptions, "allowInterpolation">,
): FairEstimate | null {
  if (points.length === 0) return null;
  const exact = points.filter((p) => p.line === line);
  if (exact.length > 0) {
    const over = weightedOver(exact);
    return {
      line,
      over,
      under: 1 - over,
      method: "exact",
      sources: exact,
      books: [...new Set(exact.map((p) => p.book))],
      confidence: confidenceFor(exact, false),
    };
  }
  if (!opts.allowInterpolation) return null;

  const byLine = new Map<number, FairPoint[]>();
  for (const p of points) byLine.set(p.line, [...(byLine.get(p.line) ?? []), p]);
  const ladder = [...byLine.entries()]
    .map(([l, ps]) => ({ line: l, over: weightedOver(ps), points: ps }))
    .sort((a, b) => a.line - b.line);
  const lo = [...ladder].reverse().find((r) => r.line < line);
  const hi = ladder.find((r) => r.line > line);
  if (!lo || !hi) return null;
  const gap = hi.line - lo.line;
  if (gap > Math.max(2, line * 0.25)) return null;
  // P(over) must fall as the line rises; a crossed ladder is not usable.
  if (hi.over > lo.over) return null;

  let over: number;
  if (Number.isInteger(line) && lo.line === line - 0.5 && hi.line === line + 0.5) {
    // Whole-number line between half-point neighbours: an exact hit is a push,
    // so P(over | no push) = P(X ≥ L+1) / (P(X ≥ L+1) + P(X ≤ L−1)). Exact, no interpolation needed.
    over = hi.over / (hi.over + (1 - lo.over));
  } else {
    const t = (line - lo.line) / gap;
    over = invLogit((1 - t) * logit(lo.over) + t * logit(hi.over));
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
  };
}
