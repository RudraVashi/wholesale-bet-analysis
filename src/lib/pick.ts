import { dayKey } from "@/lib/format";
import type { PricedRow } from "@/lib/pricing/price-row";
import type { CheatSheet, Side } from "@/lib/types";

/**
 * Pick of the Day: the single standard PrizePicks line the betting market
 * thinks is most likely to hit, among lines that clear the 2-pick break-even
 * with at least two books agreeing and recent prices. Some days nothing
 * qualifies, and "no pick" is the honest answer.
 */

export type PickSource = "board" | "cheatsheet";
export type PickConfidence = "high" | "medium" | "low";

export interface PickCandidate {
  key: string;
  propKey: string;
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  stat: string;
  line: number;
  side: Side;
  startsAt: string | null;
  /** Same value for every prop in one game, across both sources. */
  gameKey: string;
  /** Market (no-vig) probability this side hits. */
  fair: number;
  books: string[];
  /** When the book prices behind `fair` were observed. */
  pricesAsOf: string | null;
  source: PickSource;
  /** Cached board row, when there is one (needed to add it to the slip). */
  rowId: string | null;
  /** PrizePicks marks the line odds-adjusted (pays differently). Null when not known. */
  adjusted: boolean | null;
  lastGames: number | null;
  lastHits: number | null;
}

export function normName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function propKey(player: string, stat: string, line: number): string {
  return `${normName(player)}|${normName(stat)}|${line}`;
}

export function gameKey(team: string | null, opponent: string | null, startsAt: string | null, player: string): string {
  if (team && opponent) {
    return `${[team, opponent].map((t) => t.toUpperCase()).sort().join("-")}|${startsAt?.slice(0, 13) ?? "?"}`;
  }
  return `solo|${normName(player)}|${startsAt ?? "?"}`;
}

interface PropInfo {
  adjusted: boolean | null;
  side: Side;
  lastGames: number | null;
  lastHits: number | null;
}

/** What the cheat sheet knows about each prop it lists: payout type and recent results. */
export function cheatIndex(sheets: CheatSheet[]): Map<string, PropInfo> {
  const map = new Map<string, PropInfo>();
  for (const s of sheets) {
    for (const r of s.rows) {
      const k = propKey(r.player, r.stat, r.line);
      const prev = map.get(k);
      if (!prev || (prev.adjusted == null && r.adjustedPayout != null)) {
        map.set(k, { adjusted: r.adjustedPayout, side: r.side, lastGames: r.lastGames, lastHits: r.lastHits });
      }
    }
  }
  return map;
}

/** Recent games that beat the line on `side`. Pushes are already excluded, so the other side is the remainder. */
function hitsFor(info: PropInfo | undefined, side: Side): number | null {
  if (!info || info.lastHits == null) return null;
  if (info.side === side) return info.lastHits;
  return info.lastGames != null ? info.lastGames - info.lastHits : null;
}

export function candidatesFromBoard(
  priced: PricedRow[],
  pricesAsOf: string | null,
  index: Map<string, PropInfo>,
): PickCandidate[] {
  const out: PickCandidate[] = [];
  for (const p of priced) {
    const r = p.row;
    if (r.tier !== "standard" || !p.fair) continue;
    const pk = propKey(r.player, r.stat, r.line);
    const info = index.get(pk);
    for (const leg of p.legs) {
      out.push({
        key: `${pk}|${leg.side}`,
        propKey: pk,
        league: r.league,
        player: r.player,
        team: r.team,
        opponent: r.opponent,
        stat: r.stat,
        line: r.line,
        side: leg.side,
        startsAt: r.startsAt,
        gameKey: gameKey(r.team, r.opponent, r.startsAt, r.player),
        fair: leg.fair,
        books: p.fair.books,
        pricesAsOf,
        source: "board",
        rowId: r.id,
        adjusted: info?.adjusted ?? null,
        lastGames: info?.lastGames ?? null,
        lastHits: hitsFor(info, leg.side),
      });
    }
  }
  return out;
}

export function candidatesFromCheatSheet(sheet: CheatSheet): PickCandidate[] {
  const out: PickCandidate[] = [];
  for (const r of sheet.rows) {
    if (r.tier !== "standard" || r.fair == null) continue;
    const pk = propKey(r.player, r.stat, r.line);
    out.push({
      key: `${pk}|${r.side}`,
      propKey: pk,
      league: r.league,
      player: r.player,
      team: r.team,
      opponent: r.opponent,
      stat: r.stat,
      line: r.line,
      side: r.side,
      startsAt: r.startsAt,
      gameKey: gameKey(r.team, r.opponent, r.startsAt, r.player),
      fair: r.fair,
      books: r.books,
      pricesAsOf: sheet.pricesAsOf,
      source: "cheatsheet",
      rowId: null,
      adjusted: r.adjustedPayout,
      lastGames: r.lastGames,
      lastHits: r.lastHits,
    });
  }
  return out;
}

const time = (iso: string | null) => {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) ? t : 0;
};

/** One candidate per prop and side: the one with the newer prices, keeping what the other knows. */
export function mergeCandidates(lists: PickCandidate[][]): PickCandidate[] {
  const out = new Map<string, PickCandidate>();
  for (const c of lists.flat()) {
    const prev = out.get(c.key);
    if (!prev) {
      out.set(c.key, c);
      continue;
    }
    const [base, other] = time(c.pricesAsOf) > time(prev.pricesAsOf) ? [c, prev] : [prev, c];
    out.set(c.key, {
      ...base,
      rowId: base.rowId ?? other.rowId,
      adjusted: base.adjusted ?? other.adjusted,
      lastGames: base.lastGames ?? other.lastGames,
      lastHits: base.lastHits ?? other.lastHits,
    });
  }
  return [...out.values()];
}

export interface PickOptions {
  now: number;
  /** Per-pick probability needed to break even at the standard payout (2-pick Power: 57.7%). */
  threshold: number;
  /** Standard 2-pick Power multiplier (3x). */
  pairMultiplier: number;
  minBooks?: number;
  maxPriceAgeSec?: number;
  horizonHours?: number;
}

export interface ScoredPick extends PickCandidate {
  /** Fair minus threshold, in probability units. */
  cushion: number;
  priceAgeSec: number | null;
  confidence: PickConfidence;
}

export interface PickPair {
  partner: ScoredPick;
  /** Chance both hit, treating the two games as independent. */
  bothHit: number;
  /** Expected return per $1 at the standard 2-pick payout. */
  evAtStandard: number;
  /** Smallest 2-pick payout PrizePicks must show for the pair to break even. */
  minPayout: number;
}

export type MissReason = "one_book" | "no_books" | "stale_prices" | "price_time_unknown" | "below_threshold";

export interface PickOutcome {
  pick: ScoredPick | null;
  pair: PickPair | null;
  /** Without a pick: the closest candidate and why it fell short. */
  nearMiss: ScoredPick | null;
  nearMissReason: MissReason | null;
  eligible: number;
  /** Priced standard lines starting inside the window. */
  considered: number;
}

export const PICK_DEFAULTS = { minBooks: 2, maxPriceAgeSec: 30 * 60, horizonHours: 36 } as const;

export function confidenceOf(books: number, cushion: number, priceAgeSec: number | null): PickConfidence {
  if (books >= 3 && cushion >= 0.03 && priceAgeSec != null && priceAgeSec <= 15 * 60) return "high";
  if (books >= 2 && cushion >= 0.015) return "medium";
  return "low";
}

export function choosePick(candidates: PickCandidate[], opts: PickOptions): PickOutcome {
  const minBooks = opts.minBooks ?? PICK_DEFAULTS.minBooks;
  const maxAge = opts.maxPriceAgeSec ?? PICK_DEFAULTS.maxPriceAgeSec;
  const horizonMs = (opts.horizonHours ?? PICK_DEFAULTS.horizonHours) * 3600_000;

  const scored: ScoredPick[] = candidates
    .filter((c) => {
      const start = Date.parse(c.startsAt ?? "");
      return Number.isFinite(start) && start > opts.now && start <= opts.now + horizonMs;
    })
    .map((c) => {
      const t = Date.parse(c.pricesAsOf ?? "");
      const priceAgeSec = Number.isFinite(t) ? Math.max(0, Math.round((opts.now - t) / 1000)) : null;
      const cushion = c.fair - opts.threshold;
      return { ...c, cushion, priceAgeSec, confidence: confidenceOf(c.books.length, cushion, priceAgeSec) };
    })
    .sort((a, b) => b.fair - a.fair || b.books.length - a.books.length || time(a.startsAt) - time(b.startsAt));

  const failure = (c: ScoredPick): MissReason | null => {
    if (c.books.length < minBooks) return c.books.length === 0 ? "no_books" : "one_book";
    if (c.priceAgeSec == null) return "price_time_unknown";
    if (c.priceAgeSec > maxAge) return "stale_prices";
    if (c.fair < opts.threshold) return "below_threshold";
    return null;
  };

  const eligible = scored.filter((c) => failure(c) === null);
  const pick = eligible[0] ?? null;
  if (!pick) {
    const nearMiss = scored[0] ?? null;
    return {
      pick: null,
      pair: null,
      nearMiss,
      nearMissReason: nearMiss ? failure(nearMiss) : null,
      eligible: 0,
      considered: scored.length,
    };
  }

  const partner =
    eligible.find((c) => c.gameKey !== pick.gameKey && normName(c.player) !== normName(pick.player)) ?? null;
  const pair: PickPair | null = partner
    ? {
        partner,
        bothHit: pick.fair * partner.fair,
        evAtStandard: opts.pairMultiplier * pick.fair * partner.fair - 1,
        minPayout: 1 / (pick.fair * partner.fair),
      }
    : null;

  return { pick, pair, nearMiss: null, nearMissReason: null, eligible: eligible.length, considered: scored.length };
}

// ---------------------------------------------------------------------------
// Track record: the first qualifying pick for a game day is locked and kept,
// so the record can't be cherry-picked after the fact.

export type PickResult = "open" | "hit" | "miss" | "push" | "void";

export interface PickRecordLeg {
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  stat: string;
  line: number;
  side: Side;
  startsAt: string | null;
  fair: number;
  books: string[];
  adjusted: boolean | null;
  rowId: string | null;
}

export interface PickRecord extends PickRecordLeg {
  id: string;
  /** Game day in the desk time zone, YYYY-MM-DD. */
  day: string;
  lockedAt: string;
  key: string;
  confidence: PickConfidence;
  threshold: number;
  partner: PickRecordLeg | null;
  result: PickResult;
}

function legOf(c: PickCandidate): PickRecordLeg {
  return {
    league: c.league,
    player: c.player,
    team: c.team,
    opponent: c.opponent,
    stat: c.stat,
    line: c.line,
    side: c.side,
    startsAt: c.startsAt,
    fair: c.fair,
    books: c.books,
    adjusted: c.adjusted,
    rowId: c.rowId,
  };
}

export function recordFrom(outcome: PickOutcome, threshold: number, lockedAt: string): PickRecord | null {
  const pick = outcome.pick;
  const day = pick ? dayKey(pick.startsAt) : null;
  if (!pick || !day) return null;
  return {
    ...legOf(pick),
    id: `${day}|${pick.key}`,
    day,
    lockedAt,
    key: pick.key,
    confidence: pick.confidence,
    threshold,
    partner: outcome.pair ? legOf(outcome.pair.partner) : null,
    result: "open",
  };
}

/** Hours after the start time that a locked pick stays on the card. */
const SHOW_HOURS_AFTER_START = 6;

/** The locked pick to show now: one whose game hasn't long finished, newest day first. */
export function activeRecord(records: PickRecord[], now: number): PickRecord | null {
  const live = records.filter((r) => {
    const t = Date.parse(r.startsAt ?? "");
    return Number.isFinite(t) && t + SHOW_HOURS_AFTER_START * 3600_000 > now;
  });
  live.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  return live[0] ?? null;
}

export interface TrackRecord {
  total: number;
  graded: number;
  hits: number;
  misses: number;
  pushes: number;
  voids: number;
  open: number;
  /** Sum of locked fair probabilities over hit/miss picks: hits expected if the market's odds were exactly right. */
  expectedHits: number;
}

export function trackRecord(records: PickRecord[]): TrackRecord {
  const t: TrackRecord = { total: records.length, graded: 0, hits: 0, misses: 0, pushes: 0, voids: 0, open: 0, expectedHits: 0 };
  for (const r of records) {
    if (r.result === "hit" || r.result === "miss") {
      t.graded += 1;
      t.expectedHits += r.fair;
      if (r.result === "hit") t.hits += 1;
      else t.misses += 1;
    } else if (r.result === "push") t.pushes += 1;
    else if (r.result === "void") t.voids += 1;
    else t.open += 1;
  }
  return t;
}
