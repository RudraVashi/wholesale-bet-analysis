import { mayNotPlay, type GoalieCheck } from "@/lib/availability";
import type { InjuryNote } from "@/lib/context";
import { dayKey } from "@/lib/format";
import { normName } from "@/lib/names";
import { ageShare, isCurrent, stillUp } from "@/lib/pricing/fresh";
import { fairAsOf, type PricedRow } from "@/lib/pricing/price-row";
import { SHEET_SD, sheetCounted } from "@/lib/pricing/trust";
import type { Recent } from "@/lib/recent";
import type { CheatSheet, OpenedPrice, Side } from "@/lib/types";

export { normName };

/**
 * Pick of the Day: the single standard PrizePicks line most likely to hit, among
 * lines that clear the 2-pick break-even with at least two books agreeing and
 * prices that still count for the game. Lines are judged by their counted chance: the
 * sportsbooks', discounted for how noisy their prices are (see pricing/trust), so a line
 * one book prices high doesn't beat one six books agree on. A line only the cheat sheet
 * prices keeps about a quarter of its lean, so it never gets there on its own. Nobody the
 * injury report says may miss the game is picked. Some days nothing qualifies; then the card shows a "lean": the safest line, clearly marked as short
 * of break-even, so there is still something to track.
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
  /**
   * The chance picks are chosen and judged by: `fair` discounted for price noise. Missing
   * means no discount (see countedOf).
   */
  counted?: number;
  /** Noise in `fair`, as a standard error in log-odds (see pricing/trust). */
  se?: number;
  /** Who set `fair`: sportsbooks, or only the free cheat sheet. */
  basis?: PriceBasis;
  /** The number the books hang, whether none of them hangs this line's, and where they opened. */
  number?: number | null;
  moved?: boolean;
  opened?: OpenedPrice | null;
  /** When PrizePicks was last seen with this number. */
  lineAsOf?: string | null;
  books: string[];
  /** When the book prices behind `fair` were observed. */
  pricesAsOf: string | null;
  source: PickSource;
  /** Cached board row, when there is one (needed to add it to the slip). */
  rowId: string | null;
  /** PrizePicks marks the line odds-adjusted (pays differently). Null when not known. */
  adjusted: boolean | null;
  /** Whether PrizePicks offers only this side of the line. Missing when just the cheat sheet lists it, which doesn't say. */
  oneWay?: boolean;
  /** The player's last games in this stat, from box scores. Null when they can't say, missing until they're read. */
  recent?: Recent | null;
  /** Cheat-sheet lines: the first price the desk saved for this side and the price now on the same footing (`to`). */
  open?: { fair: number; at: string; to?: number } | null;
  /** Cheat-sheet lines the books price: the sheet's own chance of this side, only to compare. */
  sheetFair?: number | null;
  /** The player's listing on ESPN's injury report, when they have one. */
  injury?: InjuryNote | null;
  /** A goalie's stats: who ESPN has in goal for the team, when it says. */
  goalie?: GoalieCheck | null;
}

export type PriceBasis = "books" | "sheet";

/** The same line's other side: the cheat sheet lists only the one it leans to, and the two chances add to 1. */
export function otherSide(c: PickCandidate): PickCandidate {
  const side = c.side === "over" ? "under" : "over";
  return {
    ...c,
    key: `${c.propKey}|${side}`,
    side,
    fair: 1 - c.fair,
    counted: c.counted != null ? 1 - c.counted : undefined,
    // The first price was for the side it listed.
    open: null,
    sheetFair: c.sheetFair != null ? 1 - c.sheetFair : c.sheetFair,
  };
}

/** The chance a line is chosen and judged by: its counted chance, or the market's where there's none. */
export const countedOf = (c: { fair: number; counted?: number | null }): number => c.counted ?? c.fair;

/** A line on its likelier side, unless PrizePicks only offers the other one. */
export const onLikelierSide = <T extends PickCandidate>(c: T): T => (countedOf(c) < 0.5 && !c.oneWay ? (otherSide(c) as T) : c);

export function propKey(player: string, stat: string, line: number): string {
  return `${normName(player)}|${normName(stat)}|${line}`;
}

export function gameKey(team: string | null, opponent: string | null, startsAt: string | null, player: string): string {
  if (team && opponent) {
    return `${[team, opponent].map((t) => t.toUpperCase()).sort().join("-")}|${startsAt?.slice(0, 13) ?? "?"}`;
  }
  return `solo|${normName(player)}|${startsAt ?? "?"}`;
}

/** Whether the cheat sheet says each prop it lists pays differently, by prop; null when it doesn't say. */
export function cheatIndex(sheets: CheatSheet[]): Map<string, boolean | null> {
  const map = new Map<string, boolean | null>();
  for (const s of sheets) {
    for (const r of s.rows) {
      const k = propKey(r.player, r.stat, r.line);
      map.set(k, map.get(k) ?? r.adjustedPayout);
    }
  }
  return map;
}

/**
 * Board lines, each dated by the oldest price behind its chance (some come from the paid page,
 * some from the extra books). `pricesAsOf` is the page's own time, for prices that don't say.
 */
export function candidatesFromBoard(
  priced: PricedRow[],
  pricesAsOf: string | null,
  index: ReturnType<typeof cheatIndex>,
): PickCandidate[] {
  const out: PickCandidate[] = [];
  for (const p of priced) {
    const r = p.row;
    if (r.tier !== "standard" || !p.fair) continue;
    const asOf = fairAsOf(p) ?? pricesAsOf;
    const pk = propKey(r.player, r.stat, r.line);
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
        counted: leg.counted,
        se: p.fair.se,
        basis: "books",
        number: p.fair.typical ?? null,
        moved: p.fair.method !== "exact",
        opened: r.opened ?? null,
        lineAsOf: r.observedAt,
        books: p.fair.books,
        pricesAsOf: asOf,
        source: "board",
        rowId: r.id,
        adjusted: index.get(pk) ?? null,
        oneWay: !(r.canMore && r.canLess),
      });
    }
  }
  return out;
}

/** The sheet's standard lines. The server has already priced them (see priceSheetRow); one it didn't counts as sheet-only. */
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
      counted: r.counted ?? sheetCounted(r.fair),
      se: r.se ?? SHEET_SD,
      basis: r.basis ?? "sheet",
      number: r.extra?.number ?? null,
      moved: r.extra?.moved ?? false,
      opened: r.extra?.opened ?? null,
      lineAsOf: sheet.generatedAt ?? sheet.fetchedAt,
      books: r.books,
      // A line the extra books priced is as old as their read, not the sheet's.
      pricesAsOf: r.pricesAsOf ?? sheet.pricesAsOf,
      source: "cheatsheet",
      rowId: null,
      adjusted: r.adjustedPayout,
      open: r.open ?? null,
      sheetFair: r.sheetFair,
    });
  }
  return out;
}

const time = (iso: string | null) => {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) ? t : 0;
};

/** True when `a` is the better-priced copy: sportsbooks before the cheat sheet alone, then newer prices. */
const betterPriced = (a: PickCandidate, b: PickCandidate) =>
  a.basis !== b.basis && (a.basis === "books" || b.basis === "books")
    ? a.basis === "books"
    : time(a.pricesAsOf) > time(b.pricesAsOf);

/**
 * One candidate per prop and side, the better priced one, keeping what the other knows. When
 * PrizePicks has moved a player's line, only the number it was last seen with is kept: the old
 * one can't be played, and against the books' new number it would look like an edge. Nor can a
 * side PrizePicks doesn't offer: the cheat sheet lists the likelier one either way.
 */
export function mergeCandidates(lists: PickCandidate[][]): PickCandidate[] {
  const out = new Map<string, PickCandidate>();
  for (const c of lists.flat()) {
    const prev = out.get(c.key);
    if (!prev) {
      out.set(c.key, c);
      continue;
    }
    const [base, other] = betterPriced(c, prev) ? [c, prev] : [prev, c];
    const [latest, earlier] = time(base.lineAsOf ?? null) >= time(other.lineAsOf ?? null) ? [base, other] : [other, base];
    out.set(c.key, {
      ...base,
      rowId: base.rowId ?? other.rowId,
      adjusted: base.adjusted ?? other.adjusted,
      // Either source seeing the number confirms it.
      lineAsOf: latest.lineAsOf,
      oneWay: latest.oneWay ?? earlier.oneWay,
      // A board price and the cheat sheet's first price come from different methods, so only compare like with like.
      open: base.source === "cheatsheet" ? (base.open ?? null) : null,
    });
  }
  const prop = (c: PickCandidate) => `${c.league.toUpperCase()}|${normName(c.player)}|${normName(c.stat)}|${c.gameKey}`;
  const newest = new Map<string, { line: number; at: number }>();
  for (const c of out.values()) {
    const at = time(c.lineAsOf ?? null);
    const prev = newest.get(prop(c));
    if (!prev || at > prev.at) newest.set(prop(c), { line: c.line, at });
  }
  const only = new Map([...out.values()].filter((c) => c.oneWay).map((c) => [c.propKey, c.side]));
  return [...out.values()].filter((c) => {
    const n = newest.get(prop(c))!;
    return (c.line === n.line || time(c.lineAsOf ?? null) === n.at) && (only.get(c.propKey) ?? c.side) === c.side;
  });
}

export interface PickOptions {
  now: number;
  /** Per-pick probability needed to break even at the standard payout (2-pick Power: 57.7%). */
  threshold: number;
  /** Standard 2-pick Power multiplier (3x). */
  pairMultiplier: number;
  minBooks?: number;
  horizonHours?: number;
  /** Keep players who may not play, to see who was passed over. */
  anyHealth?: boolean;
}

export interface ScoredPick extends PickCandidate {
  /** Counted chance minus threshold, in probability units. */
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

export type MissReason =
  | "one_book"
  | "no_books"
  | "stale_prices"
  | "price_time_unknown"
  /** The books hang another number, and PrizePicks' was last seen too long ago to say it still has this one. */
  | "old_line"
  /** The injury report says the player may miss the game, or another goalie starts. */
  | "may_not_play"
  | "below_threshold";

export interface PickOutcome {
  pick: ScoredPick | null;
  pair: PickPair | null;
  /**
   * Without a pick: the most likely line that passes every check except the
   * bar (two or more books, recent prices). Below break-even, so a lean, not a bet.
   */
  lean: ScoredPick | null;
  leanPair: PickPair | null;
  /** Without a pick: the closest candidate and why it fell short. */
  nearMiss: ScoredPick | null;
  nearMissReason: MissReason | null;
  /** How many lines failed each check (first failing check only). */
  misses: Record<MissReason, number>;
  eligible: number;
  /** Priced standard lines starting inside the window. */
  considered: number;
}

export const PICK_DEFAULTS = { minBooks: 2, horizonHours: 36 } as const;

/** `age`: how much of its usable time the price has used up (see ageShare in pricing/fresh). */
export function confidenceOf(books: number, cushion: number, age: number | null): PickConfidence {
  if (books >= 3 && cushion >= 0.03 && age != null && age <= 0.5) return "high";
  if (books >= 2 && cushion >= 0.015) return "medium";
  return "low";
}

/** Sportsbooks behind a chance, for confidence: none when only the cheat sheet prices it. */
export const booksBehind = (c: Pick<PickCandidate, "basis" | "books">): number => (c.basis === "sheet" ? 0 : c.books.length);

/** Lines that pass every check except the bar: two or more books, recent prices, starting in the window, nobody who may not play. Most likely first. */
export function usableCandidates(candidates: PickCandidate[], opts: PickOptions): ScoredPick[] {
  const out = choosePickInternals(candidates, opts);
  return out.scored.filter((c) => {
    const r = out.failure(c);
    return r === null || r === "below_threshold";
  });
}

/** Starts after now and inside the window. */
export function inWindow(c: Pick<PickCandidate, "startsAt">, opts: Pick<PickOptions, "now" | "horizonHours">): boolean {
  const start = Date.parse(c.startsAt ?? "");
  return Number.isFinite(start) && start > opts.now && start <= opts.now + (opts.horizonHours ?? PICK_DEFAULTS.horizonHours) * 3600_000;
}

/** The first check a line fails, or null when it passes them all. */
export function missReason(c: PickCandidate, opts: Omit<PickOptions, "pairMultiplier">): MissReason | null {
  if (c.books.length < (opts.minBooks ?? PICK_DEFAULTS.minBooks)) return c.books.length === 0 ? "no_books" : "one_book";
  if (!Number.isFinite(Date.parse(c.pricesAsOf ?? ""))) return "price_time_unknown";
  const fresh = { now: opts.now, startsAt: c.startsAt };
  if (!isCurrent(c.pricesAsOf, fresh)) return "stale_prices";
  if (c.number != null && c.number !== c.line && !stillUp(c.lineAsOf, c.startsAt, opts.now)) return "old_line";
  if (!opts.anyHealth && mayNotPlay(c)) return "may_not_play";
  if (countedOf(c) < opts.threshold) return "below_threshold";
  return null;
}

/** The cheat sheet lists one side of a line. When the other is likelier, that's the one to go by. */
export function likelierSides(candidates: PickCandidate[]): PickCandidate[] {
  const listed = new Set(candidates.map((c) => c.key));
  return candidates.map((c) => {
    const better = onLikelierSide(c);
    return listed.has(better.key) ? c : better;
  });
}

function choosePickInternals(candidates: PickCandidate[], opts: PickOptions) {
  const scored: ScoredPick[] = likelierSides(candidates.filter((c) => inWindow(c, opts)))
    .map((c) => {
      const t = Date.parse(c.pricesAsOf ?? "");
      const priceAgeSec = Number.isFinite(t) ? Math.max(0, Math.round((opts.now - t) / 1000)) : null;
      const cushion = countedOf(c) - opts.threshold;
      const confidence = confidenceOf(booksBehind(c), cushion, ageShare(c.pricesAsOf, c.startsAt, opts.now));
      return { ...c, cushion, priceAgeSec, confidence };
    })
    // Odds-adjusted lines go last: PrizePicks may pay less on them, so their chance is judged against the wrong bar.
    // One is picked only when no standard (or unknown) line qualifies.
    .sort(
      (a, b) =>
        Number(a.adjusted === true) - Number(b.adjusted === true) ||
        countedOf(b) - countedOf(a) ||
        b.books.length - a.books.length ||
        time(a.startsAt) - time(b.startsAt),
    );

  return { scored, failure: (c: ScoredPick) => missReason(c, opts) };
}

export function choosePick(candidates: PickCandidate[], opts: PickOptions): PickOutcome {
  const { scored, failure } = choosePickInternals(candidates, opts);

  const misses: Record<MissReason, number> = {
    one_book: 0,
    no_books: 0,
    stale_prices: 0,
    price_time_unknown: 0,
    old_line: 0,
    may_not_play: 0,
    below_threshold: 0,
  };
  const reasons = new Map<ScoredPick, MissReason | null>();
  for (const c of scored) {
    const r = failure(c);
    reasons.set(c, r);
    if (r) misses[r] += 1;
  }

  const pairFor = (first: ScoredPick, pool: ScoredPick[]): PickPair | null => {
    const partner =
      pool.find((c) => c.gameKey !== first.gameKey && normName(c.player) !== normName(first.player)) ?? null;
    if (!partner) return null;
    const both = countedOf(first) * countedOf(partner);
    return { partner, bothHit: both, evAtStandard: opts.pairMultiplier * both - 1, minPayout: 1 / both };
  };

  const eligible = scored.filter((c) => reasons.get(c) === null);
  const pick = eligible[0] ?? null;
  if (!pick) {
    const nearMiss = scored[0] ?? null;
    const trusted = scored.filter((c) => {
      const r = reasons.get(c);
      return r === null || r === "below_threshold";
    });
    const lean = trusted[0] ?? null;
    return {
      pick: null,
      pair: null,
      lean,
      leanPair: lean ? pairFor(lean, trusted) : null,
      nearMiss,
      nearMissReason: nearMiss ? reasons.get(nearMiss) ?? null : null,
      misses,
      eligible: 0,
      considered: scored.length,
    };
  }

  return {
    pick,
    pair: pairFor(pick, eligible),
    lean: null,
    leanPair: null,
    nearMiss: null,
    nearMissReason: null,
    misses,
    eligible: eligible.length,
    considered: scored.length,
  };
}

// ---------------------------------------------------------------------------
// Track record: the first qualifying pick for a game day is locked and kept,
// so the record can't be cherry-picked after the fact. Leans are locked the
// same way and scored separately.

export type PickResult = "open" | "hit" | "miss" | "push" | "void";
/** "pick" clears the break-even bar; "lean" is the safest line on a day nothing does. */
export type PickKind = "pick" | "lean";

export interface PickRecordLeg {
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  stat: string;
  line: number;
  side: Side;
  startsAt: string | null;
  /** The market's chance when locked. */
  fair: number;
  /** The counted chance when locked (missing on records saved before the desk counted one). */
  counted?: number;
  /** Who set the chance when locked (missing on records saved before Dec 15 2026). */
  basis?: PriceBasis;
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
  /** Missing on records saved before leans existed: those are picks. */
  kind?: PickKind;
  /** "auto": graded from the box score. "hand": set in the History table, and auto-grading leaves it alone. */
  gradedBy?: "auto" | "hand";
  /** The player's number for the stat, from the box score. */
  actual?: number | null;
  /** What the box score showed, in words. */
  gradeNote?: string;
  /** The last market chance the desk saw before the game started (the "close"). */
  closeFair?: number;
  /** When that price was set (its pricesAsOf). */
  closeAt?: string;
}

export const kindOf = (r: Pick<PickRecord, "kind">): PickKind => r.kind ?? "pick";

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
    counted: countedOf(c),
    ...(c.basis ? { basis: c.basis } : {}),
    books: c.books,
    adjusted: c.adjusted,
    rowId: c.rowId,
  };
}

export function recordFrom(outcome: PickOutcome, threshold: number, lockedAt: string): PickRecord | null {
  const kind: PickKind = outcome.pick ? "pick" : "lean";
  const chosen = outcome.pick ?? outcome.lean;
  const pair = outcome.pick ? outcome.pair : outcome.leanPair;
  const day = chosen ? dayKey(chosen.startsAt) : null;
  if (!chosen || !day) return null;
  return {
    ...legOf(chosen),
    id: kind === "pick" ? `${day}|${chosen.key}` : `${day}|lean|${chosen.key}`,
    day,
    lockedAt,
    key: chosen.key,
    confidence: chosen.confidence,
    threshold,
    partner: pair ? legOf(pair.partner) : null,
    result: "open",
    kind,
  };
}

/**
 * True when `rec` replaces `r`: until its game starts, a day's lean gives way to a pick, and
 * one only the cheat sheet priced gives way to one the sportsbooks price.
 */
const givesWay = (r: PickRecord, rec: PickRecord) =>
  r.day === rec.day &&
  kindOf(r) === "lean" &&
  r.result === "open" &&
  Date.parse(r.startsAt ?? "") > Date.parse(rec.lockedAt) &&
  (kindOf(rec) === "pick" || (r.basis === "sheet" && rec.basis === "books"));

/** Adds a locked record. A day keeps its first pick and its first lean, apart from a lean that gives way. */
export function withLocked(records: PickRecord[], rec: PickRecord): PickRecord[] {
  if (alreadyLocked(records, rec)) return records;
  return [rec, ...records.filter((r) => !givesWay(r, rec))];
}

/** True when that game day already has a record of the same kind that this one wouldn't replace. */
export function alreadyLocked(records: PickRecord[], rec: PickRecord): boolean {
  return records.some((r) => r.day === rec.day && kindOf(r) === kindOf(rec) && !givesWay(r, rec));
}

/** What a lock may still be waiting for. */
export interface LockState {
  /** The saved boards and the cheat sheet have loaded. */
  loaded: boolean;
  /** Sportsbook prices are set up, and being read right now. */
  booksOn: boolean;
  booksReading: boolean;
  /** The injury report's first answer is still on its way. */
  injuriesReading?: boolean;
}

export type LockWait = "loading" | "books_reading" | "injuries_reading" | "sheet_only";

/**
 * What a pick or lean has to wait for before it's locked, or null when it can be. Both wait for
 * the sportsbooks and the injury report to finish being read: either could change it seconds later. A lean
 * also waits for every source, since it's only the best line once they're all in, and one
 * only the cheat sheet prices isn't locked while the sportsbooks may still price a better one.
 */
export function lockWait(rec: Pick<PickRecord, "kind" | "basis">, s: LockState): LockWait | null {
  if (s.booksReading) return "books_reading";
  if (s.injuriesReading) return "injuries_reading";
  if (kindOf(rec) === "pick") return null;
  if (!s.loaded) return "loading";
  return s.booksOn && rec.basis === "sheet" ? "sheet_only" : null;
}

/** Hours after the start time that a locked pick stays on the card. */
const SHOW_HOURS_AFTER_START = 6;

/**
 * The locked record to show now, among those whose game hasn't long finished:
 * picks before leans, games still to start before ones under way, then soonest.
 */
export function activeRecord(records: PickRecord[], now: number): PickRecord | null {
  const live = records
    .map((r) => ({ r, t: Date.parse(r.startsAt ?? "") }))
    .filter(({ t }) => Number.isFinite(t) && t + SHOW_HOURS_AFTER_START * 3600_000 > now);
  live.sort(
    (a, b) =>
      Number(kindOf(a.r) === "lean") - Number(kindOf(b.r) === "lean") ||
      Number(a.t <= now) - Number(b.t <= now) ||
      a.t - b.t,
  );
  return live[0]?.r ?? null;
}

// ---------------------------------------------------------------------------
// Beating the market: did prices move toward the pick after it was locked?
// Pros judge picks this way long before a win-loss record means anything.

/** Price moves under this don't count as a change (rounding and feed noise). */
const CLOSE_STEP_SEC = 30 * 60;

/**
 * The record with a newer pre-game price noted as its close, or null when
 * nothing changes: the game has started, the record is graded, or the price is
 * no newer (a repeat of the same price is kept only every 30 minutes).
 */
export function withClose(rec: PickRecord, fair: number, pricesAsOf: string | null, now: number): PickRecord | null {
  const start = Date.parse(rec.startsAt ?? "");
  const at = Date.parse(pricesAsOf ?? "");
  if (!Number.isFinite(start) || !Number.isFinite(at) || now >= start || at > start || rec.result !== "open") return null;
  const prev = Date.parse(rec.closeAt ?? "");
  if (Number.isFinite(prev) && at <= prev) return null;
  if (rec.closeFair === fair && Number.isFinite(prev) && at - prev < CLOSE_STEP_SEC * 1000) return null;
  return { ...rec, closeFair: fair, closeAt: new Date(at).toISOString() };
}

export interface MarketMove {
  /** Records whose game has started and that have a close. */
  n: number;
  /** Close moved toward the pick by half a point or more. */
  toward: number;
  against: number;
  /** Average close minus locked chance, in probability units. */
  avg: number;
}

export function marketMove(records: Pick<PickRecord, "fair" | "closeFair" | "startsAt">[], now: number): MarketMove {
  const done = records.filter((r) => r.closeFair != null && Date.parse(r.startsAt ?? "") <= now);
  const moves = done.map((r) => r.closeFair! - r.fair);
  return {
    n: moves.length,
    toward: moves.filter((m) => m >= 0.005).length,
    against: moves.filter((m) => m <= -0.005).length,
    avg: moves.length ? moves.reduce((a, b) => a + b, 0) / moves.length : 0,
  };
}

// ---------------------------------------------------------------------------
// Partners and the day's market

/**
 * A second line from another game for a pick that has none: one that clears
 * the bar if any does, else the most likely line two or more books agree on
 * (flagged as below the bar).
 */
export function findPartner(
  first: Pick<PickRecordLeg, "player" | "team" | "opponent" | "startsAt">,
  candidates: PickCandidate[],
  opts: PickOptions,
): { partner: ScoredPick; clears: boolean } | null {
  const game = gameKey(first.team, first.opponent, first.startsAt, first.player);
  const pool = usableCandidates(candidates, opts).filter(
    (c) => c.gameKey !== game && normName(c.player) !== normName(first.player),
  );
  const clearing = pool.find((c) => countedOf(c) >= opts.threshold);
  if (clearing) return { partner: clearing, clears: true };
  return pool[0] ? { partner: pool[0], clears: false } : null;
}

export interface MarketSummary {
  /** Lines two or more books price with recent prices, starting in the window. */
  trusted: number;
  /** Of those, how many PrizePicks marks odds-adjusted. */
  adjusted: number;
  /** Highest counted chance among the standard-payout lines. */
  bestStandard: number | null;
  /** Highest counted chance among the odds-adjusted lines. */
  bestAdjusted: number | null;
}

/** Why a day has no pick, in numbers: how much of the board PrizePicks has odds-adjusted. */
export function marketSummary(candidates: PickCandidate[], opts: PickOptions): MarketSummary {
  const u = usableCandidates(candidates, opts);
  const adj = u.filter((c) => c.adjusted === true);
  const std = u.filter((c) => c.adjusted !== true);
  const top = (list: ScoredPick[]) => (list.length ? Math.max(...list.map(countedOf)) : null);
  return { trusted: u.length, adjusted: adj.length, bestStandard: top(std), bestAdjusted: top(adj) };
}

export interface TrackRecord {
  total: number;
  graded: number;
  hits: number;
  misses: number;
  pushes: number;
  voids: number;
  open: number;
  /** Sum of the chances counted when locked over hit/miss picks: the hits to expect if they were exactly right. */
  expectedHits: number;
}

export function trackRecord(records: Pick<PickRecord, "result" | "fair" | "counted">[]): TrackRecord {
  const t: TrackRecord = { total: records.length, graded: 0, hits: 0, misses: 0, pushes: 0, voids: 0, open: 0, expectedHits: 0 };
  for (const r of records) {
    if (r.result === "hit" || r.result === "miss") {
      t.graded += 1;
      t.expectedHits += countedOf(r);
      if (r.result === "hit") t.hits += 1;
      else t.misses += 1;
    } else if (r.result === "push") t.pushes += 1;
    else if (r.result === "void") t.voids += 1;
    else t.open += 1;
  }
  return t;
}
