import { americanToDecimal } from "@/lib/pricing/odds";
import type { BookId } from "@/lib/types";

/**
 * Game lines: who wins each game, priced by the prediction markets (Kalshi and
 * Polymarket, both free and keyless), plus the math for checking a moneyline
 * combo like the ones FanDuel Predicts, Kalshi or a sportsbook parlay offer.
 */

export type GameLeague = "NBA" | "NFL" | "NHL" | "CBB" | "CFB";
export type GameVenue = Extract<BookId, "kalshi" | "polymarket">;
export type TeamSide = "away" | "home";

export interface GameLeagueInfo {
  id: GameLeague;
  label: string;
  kalshiSeries: string;
  /** Kalshi's point-spread and game-total ladders. */
  spreadSeries: string;
  totalSeries: string;
  /** "points" or "goals". */
  unit: string;
  /** Polymarket game slugs look like `nba-mil-mem-2026-12-12`. Null: not matched. */
  polyPrefix: string | null;
  /** Kalshi team code → Polymarket code, where they differ. */
  polyAlias: Record<string, string>;
}

export const GAME_LEAGUES: GameLeagueInfo[] = [
  { id: "NBA", label: "NBA", kalshiSeries: "KXNBAGAME", spreadSeries: "KXNBASPREAD", totalSeries: "KXNBATOTAL", unit: "points", polyPrefix: "nba", polyAlias: {} },
  { id: "NFL", label: "NFL", kalshiSeries: "KXNFLGAME", spreadSeries: "KXNFLSPREAD", totalSeries: "KXNFLTOTAL", unit: "points", polyPrefix: "nfl", polyAlias: { LAR: "la" } },
  {
    id: "NHL",
    label: "NHL",
    kalshiSeries: "KXNHLGAME",
    spreadSeries: "KXNHLSPREAD",
    totalSeries: "KXNHLTOTAL",
    unit: "goals",
    polyPrefix: "nhl",
    polyAlias: { MTL: "mon", VGK: "las", UTA: "utah", LA: "lak" },
  },
  { id: "CBB", label: "College hoops", kalshiSeries: "KXNCAAMBGAME", spreadSeries: "KXNCAAMBSPREAD", totalSeries: "KXNCAAMBTOTAL", unit: "points", polyPrefix: null, polyAlias: {} },
  { id: "CFB", label: "College football", kalshiSeries: "KXNCAAFGAME", spreadSeries: "KXNCAAFSPREAD", totalSeries: "KXNCAAFTOTAL", unit: "points", polyPrefix: null, polyAlias: {} },
];

export function gameLeague(id: string | null | undefined): GameLeagueInfo | null {
  const up = (id ?? "").toUpperCase();
  return GAME_LEAGUES.find((l) => l.id === up) ?? null;
}

export const VENUE_LABEL: Record<GameVenue, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };

/** One venue's price for the away team winning. */
export interface GameQuote {
  venue: GameVenue;
  /** No-vig chance the away team wins, from bid/ask midpoints. */
  away: number;
  /** Widest bid/ask spread behind it, in probability units. */
  spread: number;
  volume: number | null;
  /** When the venue last updated this market, if it says. */
  updatedAt: string | null;
}

export interface GameTeam {
  code: string;
  name: string;
}

/**
 * A market's price ladder: for each half-point x, the chance the number ends
 * above x. For spreads the number is the home margin (home score minus away);
 * for totals it is both scores added. Kalshi only.
 */
export interface Ladder {
  /** Sorted by x, chances non-increasing. */
  points: { x: number; p: number }[];
  updatedAt: string | null;
}

export interface GameLine {
  id: string;
  league: GameLeague;
  /** Game date as the venues list it (US Eastern), YYYY-MM-DD. */
  date: string;
  startsAt: string | null;
  /** False when the start is estimated from Kalshi's settle time. */
  startExact: boolean;
  away: GameTeam;
  home: GameTeam;
  quotes: GameQuote[];
  /** Home margin ladder, when Kalshi lists one. */
  spread?: Ladder | null;
  /** Game total ladder, when Kalshi lists one. */
  total?: Ladder | null;
}

export interface GameSourceStatus {
  venue: GameVenue;
  /** What this row covers when a venue has more than one, e.g. "spreads & totals". */
  what?: string;
  ok: boolean;
  /** Games this venue priced. */
  priced: number;
  error?: string;
}

export interface GameBoardPayload {
  league: GameLeague;
  fetchedAt: string | null;
  games: GameLine[];
  sources: GameSourceStatus[];
}

// ---------------------------------------------------------------------------
// Parsing venue data

const MONTHS: Record<string, string> = {
  JAN: "01", FEB: "02", MAR: "03", APR: "04", MAY: "05", JUN: "06",
  JUL: "07", AUG: "08", SEP: "09", OCT: "10", NOV: "11", DEC: "12",
};

/** Kalshi's "26DEC12" → "2026-12-12". */
export function kalshiDate(code: string): string | null {
  const m = /^(\d{2})([A-Z]{3})(\d{2})$/.exec(code);
  const mon = m ? MONTHS[m[2]!] : undefined;
  return m && mon ? `20${m[1]}-${mon}-${m[3]}` : null;
}

export const num = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

/** Wider than 15¢ and a midpoint says little; such quotes are skipped (same rule as props). */
export const MAX_SPREAD = 0.15;
/** Kalshi lists when a game market settles, about three hours after the start. */
const KALSHI_SETTLE_HOURS = 3;
/** Venues further apart than this on one game are probably not the same market. */
const MAX_VENUE_GAP = 0.15;

function midpoint(bid: number | null, ask: number | null): { mid: number; spread: number } | null {
  if (bid == null || ask == null || bid <= 0 || ask >= 1 || ask < bid) return null;
  const spread = ask - bid;
  return spread > MAX_SPREAD ? null : { mid: (bid + ask) / 2, spread };
}

export interface KalshiMarket {
  ticker?: string;
  floor_strike?: number | string;
  result?: string;
  status?: string;
  /** Once settled: the final score ("94-84") for game markets, the margin or total for ladders. */
  expiration_value?: string;
  yes_sub_title?: string;
  yes_bid_dollars?: string | number;
  yes_ask_dollars?: string | number;
  volume_fp?: string | number;
  expected_expiration_time?: string;
  updated_time?: string;
}

export interface KalshiEvent {
  event_ticker?: string;
  markets?: KalshiMarket[];
}

const codeOf = (m: KalshiMarket) => (m.ticker ?? "").split("-").pop() ?? "";

export function gameFromKalshi(e: KalshiEvent, league: GameLeague): GameLine | null {
  const code = (e.event_ticker ?? "").split("-")[1] ?? "";
  const date = kalshiDate(code.slice(0, 7));
  const teams = code.slice(7);
  const markets = (e.markets ?? []).filter((m) => codeOf(m));
  if (!date || markets.length !== 2) return null;
  const [m1, m2] = markets as [KalshiMarket, KalshiMarket];
  // The event code lists the away team first: KXNBAGAME-26DEC12CHAWAS is Charlotte at Washington.
  const awayM = teams === codeOf(m1) + codeOf(m2) ? m1 : teams === codeOf(m2) + codeOf(m1) ? m2 : null;
  if (!awayM) return null;
  const homeM = awayM === m1 ? m2 : m1;

  const a = midpoint(num(awayM.yes_bid_dollars), num(awayM.yes_ask_dollars));
  const h = midpoint(num(homeM.yes_bid_dollars), num(homeM.yes_ask_dollars));
  let away: number | null = null;
  let spread = 0;
  if (a && h) {
    away = a.mid / (a.mid + h.mid);
    spread = Math.max(a.spread, h.spread);
  } else if (a) {
    away = a.mid;
    spread = a.spread;
  } else if (h) {
    away = 1 - h.mid;
    spread = h.spread;
  }

  const settle = Date.parse(awayM.expected_expiration_time ?? "");
  const vol = (num(awayM.volume_fp) ?? 0) + (num(homeM.volume_fp) ?? 0);
  const updated = [awayM.updated_time, homeM.updated_time].filter((t): t is string => Boolean(t)).sort().pop() ?? null;
  return {
    id: `${league}|${date}|${codeOf(awayM)}|${codeOf(homeM)}`,
    league,
    date,
    startsAt: Number.isFinite(settle) ? new Date(settle - KALSHI_SETTLE_HOURS * 3600_000).toISOString() : null,
    startExact: false,
    away: { code: codeOf(awayM), name: awayM.yes_sub_title || codeOf(awayM) },
    home: { code: codeOf(homeM), name: homeM.yes_sub_title || codeOf(homeM) },
    quotes: away != null ? [{ venue: "kalshi", away, spread, volume: vol || null, updatedAt: updated }] : [],
  };
}

/** Kalshi's code for a game: "2026-12-12", CHA, WAS → "26DEC12CHAWAS". */
export function kalshiCode(date: string, away: string, home: string): string | null {
  const m = /^20(\d{2})-(\d{2})-(\d{2})$/.exec(date);
  const mon = m ? Object.keys(MONTHS).find((k) => MONTHS[k] === m[2]) : undefined;
  return m && mon ? `${m[1]}${mon}${m[3]}${away}${home}` : null;
}

/** The game code an event ticker names, e.g. KXNBASPREAD-26DEC12MILMEM → 26DEC12MILMEM. */
export const eventCode = (e: KalshiEvent) => (e.event_ticker ?? "").split("-")[1] ?? "";

/**
 * Pool-adjacent-violators: the closest non-increasing sequence, so a thin
 * market quoting 41% above 40.5 and 43% above 42.5 doesn't produce nonsense.
 */
function nonIncreasing(ps: number[]): number[] {
  const blocks: { sum: number; n: number }[] = [];
  for (const p of ps) {
    blocks.push({ sum: p, n: 1 });
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1]!;
      const a = blocks[blocks.length - 2]!;
      if (a.sum / a.n >= b.sum / b.n) break;
      blocks.splice(blocks.length - 2, 2, { sum: a.sum + b.sum, n: a.n + b.n });
    }
  }
  return blocks.flatMap((b) => Array<number>(b.n).fill(b.sum / b.n));
}

export function makeLadder(raw: { x: number; p: number }[], updatedAt: string | null): Ladder | null {
  const byX = new Map<number, number[]>();
  for (const r of raw) {
    if (!Number.isFinite(r.x) || !Number.isFinite(r.p)) continue;
    byX.set(r.x, [...(byX.get(r.x) ?? []), r.p]);
  }
  const sorted = [...byX.entries()].map(([x, ps]) => ({ x, p: ps.reduce((a, b) => a + b, 0) / ps.length })).sort((a, b) => a.x - b.x);
  if (sorted.length < 3) return null;
  const fixed = nonIncreasing(sorted.map((r) => r.p));
  return { points: sorted.map((r, i) => ({ x: r.x, p: fixed[i]! })), updatedAt };
}

const latest = (ms: KalshiMarket[]) => ms.map((m) => m.updated_time).filter((t): t is string => Boolean(t)).sort().pop() ?? null;

/**
 * The home-margin ladder from Kalshi's spread markets ("Memphis wins by over
 * 8.5 points"): a home market at s says the margin is above s; an away market
 * at s says it is below -s. The moneyline pins the middle: with no ties, the
 * margin is above -0.5 and above 0.5 exactly when the home team wins.
 */
export function spreadLadder(e: KalshiEvent, g: Pick<GameLine, "away" | "home">, homeWin: number | null): Ladder | null {
  const raw: { x: number; p: number }[] = [];
  for (const m of e.markets ?? []) {
    const suffix = codeOf(m);
    const strike = num(m.floor_strike);
    const q = midpoint(num(m.yes_bid_dollars), num(m.yes_ask_dollars));
    if (strike == null || !q) continue;
    // Longest matching code first, so LAC isn't read as LA.
    const team = [g.home.code, g.away.code].sort((a, b) => b.length - a.length).find((c) => suffix.startsWith(c) && /^\d+$/.test(suffix.slice(c.length)));
    if (team === g.home.code) raw.push({ x: strike, p: q.mid });
    else if (team === g.away.code) raw.push({ x: -strike, p: 1 - q.mid });
  }
  if (homeWin != null) raw.push({ x: -0.5, p: homeWin }, { x: 0.5, p: homeWin });
  return makeLadder(raw, latest(e.markets ?? []));
}

/** The game-total ladder from Kalshi's "Over 228.5 points" markets. */
export function totalLadder(e: KalshiEvent): Ladder | null {
  const raw: { x: number; p: number }[] = [];
  for (const m of e.markets ?? []) {
    const strike = num(m.floor_strike);
    const q = midpoint(num(m.yes_bid_dollars), num(m.yes_ask_dollars));
    if (strike != null && q) raw.push({ x: strike, p: q.mid });
  }
  return makeLadder(raw, latest(e.markets ?? []));
}

const logit = (p: number) => {
  const c = Math.min(0.995, Math.max(0.005, p));
  return Math.log(c / (1 - c));
};
const unlogit = (z: number) => 1 / (1 + Math.exp(-z));

/**
 * Chance the number ends above the half-point h. Between two quoted
 * strikes it interpolates on the log-odds scale; outside them it says
 * nothing (null) rather than guess.
 */
export function ladderAbove(l: Ladder, h: number): number | null {
  const pts = l.points;
  const exact = pts.find((pt) => Math.abs(pt.x - h) < 1e-9);
  if (exact) return exact.p;
  const i = pts.findIndex((pt) => pt.x > h);
  if (i <= 0) return null;
  const a = pts[i - 1]!;
  const b = pts[i]!;
  const t = (h - a.x) / (b.x - a.x);
  return unlogit(logit(a.p) + t * (logit(b.p) - logit(a.p)));
}

/** Where the ladder crosses 50%: the market's middle number. Null if it never does. */
export function ladderMedian(l: Ladder): number | null {
  const pts = l.points;
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    if (a.p >= 0.5 && b.p <= 0.5) {
      if (a.p === b.p) return (a.x + b.x) / 2;
      const t = (logit(a.p) - logit(0.5)) / (logit(a.p) - logit(b.p));
      return a.x + t * (b.x - a.x);
    }
  }
  return null;
}

export type GameMarket = "moneyline" | "spread" | "total";
export type LegPick = TeamSide | "over" | "under";

/**
 * Scores are whole numbers, so "above 7" and "above 7.5" are the same event:
 * any line is priced at the half-point that decides it. A whole-number line
 * can also land exactly (a push, usually refunded); that chance is returned
 * separately and not counted as a win.
 */
export function legChance(
  g: Pick<GameLine, "spread" | "total">,
  market: Exclude<GameMarket, "moneyline">,
  pick: LegPick,
  line: number,
): { win: number; push: number } | null {
  const l = market === "spread" ? g.spread : g.total;
  if (!l || !Number.isFinite(line)) return null;
  const whole = Math.abs(line - Math.round(line)) < 1e-9;
  // For a spread, line is the handicap on the team picked (−7.5 means they must win by 8+).
  // Home covers when margin > −line; away covers when margin < line.
  const above = (x: number) => ladderAbove(l, Math.floor(x) + 0.5); // P(number > x)
  const atLeast = (x: number) => ladderAbove(l, Math.ceil(x) - 0.5); // P(number ≥ x)
  let win: number | null;
  let push = 0;
  if (market === "spread") {
    if (pick === "home") {
      win = above(-line);
      const lo = atLeast(-line);
      if (whole && win != null && lo != null) push = Math.max(0, lo - win);
    } else if (pick === "away") {
      const ge = atLeast(line);
      win = ge == null ? null : 1 - ge;
      const gt = above(line);
      if (whole && ge != null && gt != null) push = Math.max(0, ge - gt);
    } else return null;
  } else if (pick === "over") {
    win = above(line);
    const ge = atLeast(line);
    if (whole && win != null && ge != null) push = Math.max(0, ge - win);
  } else if (pick === "under") {
    const ge = atLeast(line);
    win = ge == null ? null : 1 - ge;
    const gt = above(line);
    if (whole && ge != null && gt != null) push = Math.max(0, ge - gt);
  } else return null;
  return win == null ? null : { win, push };
}

/**
 * The line a sportsbook would most likely hang: the half-point nearest the
 * market's middle, at least 1.5 for spreads (the smallest Kalshi lists, and
 * the usual hockey puck line). Spread lines are given as the favorite's
 * handicap, e.g. { pick: "home", line: -6.5 }.
 */
export function mainLine(g: Pick<GameLine, "spread" | "total">, market: Exclude<GameMarket, "moneyline">): { pick: LegPick; line: number } | null {
  const l = market === "spread" ? g.spread : g.total;
  const med = l ? ladderMedian(l) : null;
  if (med == null) return null;
  const half = Math.round(med - 0.5) + 0.5;
  if (market === "total") return { pick: "over", line: half };
  const size = Math.max(1.5, Math.abs(half));
  return med >= 0 ? { pick: "home", line: -size } : { pick: "away", line: -size };
}

export function polySlug(info: GameLeagueInfo, g: Pick<GameLine, "away" | "home" | "date">): string | null {
  if (!info.polyPrefix) return null;
  const code = (c: string) => (info.polyAlias[c] ?? c).toLowerCase();
  return `${info.polyPrefix}-${code(g.away.code)}-${code(g.home.code)}-${g.date}`;
}

export interface PolyMarket {
  slug?: string;
  bestBid?: number | string;
  bestAsk?: number | string;
  gameStartTime?: string;
  updatedAt?: string;
  volumeNum?: number | string;
  sportsMarketType?: string;
  active?: boolean;
  closed?: boolean;
}

/** "2026-12-12 22:00:00+00" → ISO. */
export function polyTime(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = Date.parse(s.trim().replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/**
 * A Polymarket moneyline quote. Its first outcome is the team named first in
 * the slug, the away team; bestBid/bestAsk are for that outcome.
 */
export function quoteFromPoly(m: PolyMarket): { quote: GameQuote; startsAt: string | null } | null {
  if (m.closed || m.active === false) return null;
  if (m.sportsMarketType && m.sportsMarketType !== "moneyline") return null;
  const q = midpoint(num(m.bestBid), num(m.bestAsk));
  if (!q) return null;
  return {
    quote: { venue: "polymarket", away: q.mid, spread: q.spread, volume: num(m.volumeNum), updatedAt: m.updatedAt ?? null },
    startsAt: polyTime(m.gameStartTime),
  };
}

/** Adds a Polymarket quote to a Kalshi game, unless the two clearly disagree on which side is which. */
export function withPoly(g: GameLine, p: { quote: GameQuote; startsAt: string | null }): GameLine {
  const kalshi = g.quotes.find((q) => q.venue === "kalshi");
  if (kalshi && Math.abs(kalshi.away - p.quote.away) > MAX_VENUE_GAP) return g;
  return {
    ...g,
    startsAt: p.startsAt ?? g.startsAt,
    startExact: p.startsAt != null || g.startExact,
    quotes: [...g.quotes.filter((q) => q.venue !== "polymarket"), p.quote],
  };
}

// ---------------------------------------------------------------------------
// Fair value

export interface GameFair {
  away: number;
  home: number;
  venues: GameVenue[];
  /** Largest gap between venues for the away side, in probability units. Null with one venue. */
  gap: number | null;
}

export function gameFair(g: GameLine, weights: Partial<Record<BookId, number>> = {}): GameFair | null {
  const qs = g.quotes.filter((q) => (weights[q.venue] ?? 1) > 0);
  if (qs.length === 0) return null;
  const w = qs.map((q) => weights[q.venue] ?? 1);
  const total = w.reduce((a, b) => a + b, 0);
  const away = qs.reduce((acc, q, i) => acc + q.away * w[i]!, 0) / total;
  const aways = qs.map((q) => q.away);
  return {
    away,
    home: 1 - away,
    venues: qs.map((q) => q.venue),
    gap: qs.length > 1 ? Math.max(...aways) - Math.min(...aways) : null,
  };
}

export const sideFair = (f: GameFair, side: TeamSide) => (side === "away" ? f.away : f.home);

// ---------------------------------------------------------------------------
// What the app pays

/**
 * What an app pays back per $1 staked, stake included (decimal odds).
 * Reads a multiplier (1.96x, 1.96), American odds (+150, -110, or 150),
 * or a contract price (51¢, 51c, $0.51, .51). Null when it can't tell.
 */
export function parsePayout(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, "").replace(/^x/, "").replace(/×$/, "x");
  if (!s) return null;
  let m: RegExpExecArray | null;
  if ((m = /^(\d+(?:\.\d+)?)(?:¢|c)$/.exec(s))) {
    const c = Number(m[1]);
    return c > 0 && c < 100 ? 100 / c : null;
  }
  if ((m = /^\$?(0?\.\d+)$/.exec(s))) {
    const p = Number(m[1]);
    return p > 0 && p < 1 ? 1 / p : null;
  }
  if ((m = /^([+-])(\d+(?:\.\d+)?)$/.exec(s))) {
    const n = Number(m[2]);
    return n >= 100 ? americanToDecimal(m[1] === "-" ? -n : n) : null;
  }
  if ((m = /^(\d+(?:\.\d+)?)(x?)$/.exec(s))) {
    const n = Number(m[1]);
    if (!m[2] && n >= 100) return americanToDecimal(n);
    return n > 1 ? n : null;
  }
  return null;
}

/** Expected profit per $1 staked. */
export const legEv = (fair: number, payout: number) => fair * payout - 1;

export interface ComboLegInput {
  fair: number;
  payout: number | null;
}

export interface ComboMath {
  /** Chance every leg hits, treating different games as independent. */
  hitAll: number;
  /** Payout at which the combo breaks even: 1 / hitAll. */
  fairPayout: number;
  /** The legs' payouts multiplied together, when every leg has one. */
  legProduct: number | null;
  /** The payout used for EV: what the app shows for the combo, else the legs multiplied. */
  payout: number | null;
  /** Expected profit per $1 staked. */
  ev: number | null;
  /** How much more the app's combo pays than the legs multiplied (+0.033 = 3.3% more). */
  comboBoost: number | null;
}

export function comboMath(legs: ComboLegInput[], comboPayout: number | null): ComboMath {
  const hitAll = legs.reduce((acc, l) => acc * l.fair, 1);
  const allPriced = legs.length > 0 && legs.every((l) => l.payout != null);
  const legProduct = allPriced ? legs.reduce((acc, l) => acc * (l.payout as number), 1) : null;
  const payout = legs.length === 0 ? null : comboPayout ?? legProduct;
  return {
    hitAll,
    fairPayout: hitAll > 0 ? 1 / hitAll : Infinity,
    legProduct,
    payout,
    ev: payout != null && legs.length > 0 ? hitAll * payout - 1 : null,
    comboBoost: comboPayout != null && legProduct != null ? comboPayout / legProduct - 1 : null,
  };
}

/**
 * The leg whose removal helps the combo most, judged on each leg's own payout:
 * the one priced furthest against you. Null unless every leg has a payout and
 * dropping it actually raises the combo's EV.
 */
export function weakestLeg(legs: ComboLegInput[], comboBoost: number | null): { index: number; evWithout: number } | null {
  if (legs.length < 3 || legs.some((l) => l.payout == null)) return null;
  const boost = 1 + (comboBoost ?? 0);
  const full = comboMath(legs, null);
  const fullEv = full.hitAll * (full.legProduct as number) * boost - 1;
  let best: { index: number; evWithout: number } | null = null;
  legs.forEach((_, i) => {
    const rest = legs.filter((__, j) => j !== i);
    const m = comboMath(rest, null);
    const ev = m.hitAll * (m.legProduct as number) * boost - 1;
    if (ev > fullEv + 1e-9 && (!best || ev > best.evWithout)) best = { index: i, evWithout: ev };
  });
  return best;
}

// ---------------------------------------------------------------------------
// Grading

export interface GameResult {
  id: string;
  /** The venue has settled the game. */
  final: boolean;
  awayScore: number | null;
  homeScore: number | null;
  winner: TeamSide | null;
}

export type LegOutcome = "open" | "hit" | "miss" | "push";

export interface GradableLeg {
  market: GameMarket;
  pick: LegPick;
  /** Handicap on the team picked (spread) or the total line; ignored for moneylines. */
  line: number | null;
}

/** Grades a leg from the final score. Open until the game is final (and, for spreads and totals, the score is known). */
export function gradeLeg(leg: GradableLeg, r: GameResult | null | undefined): LegOutcome {
  if (!r?.final) return "open";
  if (leg.market === "moneyline") {
    if (!r.winner) return "open";
    return leg.pick === r.winner ? "hit" : "miss";
  }
  if (r.awayScore == null || r.homeScore == null || leg.line == null) return "open";
  const cmp = (v: number): LegOutcome => (v > 0 ? "hit" : v < 0 ? "miss" : "push");
  const margin = r.homeScore - r.awayScore;
  const total = r.homeScore + r.awayScore;
  if (leg.market === "spread") {
    if (leg.pick === "home") return cmp(margin + leg.line);
    if (leg.pick === "away") return cmp(-margin + leg.line);
    return "open";
  }
  if (leg.pick === "over") return cmp(total - leg.line);
  if (leg.pick === "under") return cmp(leg.line - total);
  return "open";
}

/**
 * A combo's result from its legs: any miss loses it; otherwise open until every
 * leg is in. Pushed legs drop out, as most apps do; the payout then needs
 * checking by hand, so callers flag it.
 */
export function comboResult(outcomes: LegOutcome[]): { result: "open" | "won" | "lost" | "push"; pushed: number } {
  const pushed = outcomes.filter((o) => o === "push").length;
  if (outcomes.includes("miss")) return { result: "lost", pushed };
  if (outcomes.includes("open")) return { result: "open", pushed };
  return { result: pushed === outcomes.length ? "push" : "won", pushed };
}

// ---------------------------------------------------------------------------
// Labels

/** +8.5, −8.5, 0 (with a real minus sign). */
export const signedLine = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}`;

/** "Memphis to win", "Memphis −8.5", "Over 226.5 (MIL @ MEM)". */
export function legLabel(l: { market: GameMarket; pick: LegPick; line: number | null; team: string; away?: string; home?: string }): string {
  if (l.market === "moneyline") return `${l.team} to win`;
  if (l.market === "spread") return `${l.team} ${l.line != null ? signedLine(l.line) : ""}`.trim();
  const side = l.pick === "over" ? "Over" : "Under";
  const game = l.away && l.home ? ` (${l.away} @ ${l.home})` : "";
  return `${side} ${l.line ?? ""}${game}`;
}

/** Reads a typed line: "-8.5", "−8.5", "+3", "226.5", "pk" (0). Null if it can't. */
export function parseLine(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/\u2212/g, "-").replace(/\s+/g, "");
  if (s === "pk" || s === "pick" || s === "even") return 0;
  if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && Math.abs(n) < 1000 ? n : null;
}
