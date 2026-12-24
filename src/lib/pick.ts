import { mayNotPlay, type GoalieCheck } from "@/lib/availability";
import type { InjuryNote } from "@/lib/context";
import { isFirstQuarter } from "@/lib/first-quarter";
import { dayKey } from "@/lib/format";
import { normName } from "@/lib/names";
import { ageShare, isCurrent, seenOnList, stillUp } from "@/lib/pricing/fresh";
import { fairAsOf, type PricedRow } from "@/lib/pricing/price-row";
import { EARLY_KEEPS, leaning, SHEET_SD, sheetCounted } from "@/lib/pricing/trust";
import type { Recent } from "@/lib/recent";
import type { CheatSheet, GameHint, OpenedPrice, Side } from "@/lib/types";

export { normName };

/**
 * Pick of the Day: the single standard PrizePicks line most likely to hit, among
 * lines that clear the 2-pick break-even with at least four books agreeing and
 * prices that still count for the game. Lines are judged by their counted chance: the
 * sportsbooks', discounted for how noisy their prices are (see pricing/trust), so a line
 * one book prices high doesn't beat one six books agree on. A line only the cheat sheet
 * prices keeps about a quarter of its lean, so it never gets there on its own. Nobody the
 * injury report says may miss the game is picked. Some days nothing qualifies; then the card shows a "lean": the safest line, clearly marked as short
 * of break-even, so there is still something to track.
 */

export type PickSource = "board" | "cheatsheet";
export type PickConfidence = "high" | "medium" | "low";

/** A side of a player's stat the desk has shown (see lib/shown), with the best it said of it. */
export interface SideShown {
  side: Side;
  /** The best chance counted for it, when, and PrizePicks' number then. */
  p: number;
  at: string;
  line: number;
}

/** One side of another of the player's stats, one that counts some of the same things: rebounds + assists, next to rebounds. */
export interface RelatedSide {
  stat: string;
  line: number;
  /** The best the desk said of it, and when. */
  said?: { p: number; at: string };
  /** You're on it, and whether it's saved as played. */
  mine?: { played: boolean };
}

/** A side you're on. */
export interface SideTaken {
  side: Side;
  /** The number you have it at. */
  line: number;
  /** Saved as played, not only on your slip. */
  played: boolean;
}

export interface PickCandidate {
  key: string;
  propKey: string;
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  /** Its game, when the player's team isn't known. */
  game?: GameHint;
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
  /** When PrizePicks was last seen with this number, and the chance counted for this side then. */
  lineAsOf?: string | null;
  was?: number | null;
  /** When PrizePicks put the number up, as far as the desk knows, and whether the prices behind `fair` are from before that (see pricesSince in lib/extra-books). */
  since?: string;
  early?: boolean;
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
  /** The side the desk has been showing, and the other one when it showed that before. */
  shown?: SideShown & { before?: SideShown };
  /** The side you have on your slip, or in an entry you saved. */
  mine?: SideTaken;
  /** By side, what of the player's related stats was good earlier or is yours: the other side of this pick mostly cancels it out. */
  related?: Partial<Record<Side, RelatedSide>>;
}

export type PriceBasis = "books" | "sheet";

/** From this chance up a pick is good enough for some entry (see barsFrom in lib/plain), so its number has to be the one in the app. */
export const WORTH = 0.55;

/** The same line's other side: the cheat sheet lists only the one it leans to, and the two chances add to 1. */
export function otherSide(c: PickCandidate): PickCandidate {
  const side = c.side === "over" ? "under" : "over";
  return {
    ...c,
    key: `${c.propKey}|${side}`,
    side,
    fair: 1 - c.fair,
    counted: c.counted != null ? 1 - c.counted : undefined,
    was: c.was != null ? 1 - c.was : c.was,
    // The first price was for the side it listed.
    open: null,
    sheetFair: c.sheetFair != null ? 1 - c.sheetFair : c.sheetFair,
  };
}

/** The chance a line is chosen and judged by: its counted chance, or the market's where there's none. */
export const countedOf = (c: { fair: number; counted?: number | null }): number => c.counted ?? c.fair;

/**
 * The side of a line to keep to, if there is one. Prices cross 50-50 all day, and the side a line ends on is no
 * better than the one it left: of 290 that crossed (Dec 2026), it won 152. So the desk doesn't turn around on a
 * pick it has shown until the other side is good enough to play, and never on one of yours.
 */
function keptSide(c: PickCandidate): Side | null {
  if (c.oneWay) return null;
  if (c.mine) return c.mine.side;
  if (!c.shown) return null;
  const p = countedOf(c);
  return (c.side === c.shown.side ? 1 - p : p) >= WORTH ? null : c.shown.side;
}

/** A line on the side to show: the one to keep to, else the likelier one, unless PrizePicks only offers the other. */
export function sideToShow<T extends PickCandidate>(c: T): T {
  const keep = keptSide(c);
  return (keep ? c.side !== keep : countedOf(c) < 0.5 && !c.oneWay) ? (otherSide(c) as T) : c;
}

/** Rows from the cheat sheet have no board row; on the slip they go by prop and side instead. */
export const SHEET_ROW = "sheet:";

/** A pick's row and id on the slip. */
export function slipIds(c: Pick<PickCandidate, "rowId" | "key" | "side">): { rowId: string; id: string } {
  const rowId = c.rowId ?? `${SHEET_ROW}${c.key}`;
  return { rowId, id: `${rowId}:${c.side}` };
}

export function propKey(player: string, stat: string, line: number): string {
  return `${normName(player)}|${normName(stat)}|${line}`;
}

/** Both teams in its game, when they're known: the player's own first, when that's known too. */
export const teamsIn = (p: Pick<PickCandidate, "team" | "opponent" | "game">): [string, string] | null =>
  p.team && p.opponent ? [p.team, p.opponent] : (p.game?.teams ?? null);

/** "PHX vs DET", with a question mark for a team nobody names. */
export const matchup = (p: Pick<PickCandidate, "team" | "opponent" | "game">): string =>
  !p.team && !p.opponent && p.game?.teams ? p.game.teams.join(" vs ") : `${p.team ?? "?"} vs ${p.opponent ?? "?"}`;

export function gameKey(team: string | null, opponent: string | null, startsAt: string | null, player: string, game?: GameHint): string {
  const teams = teamsIn({ team, opponent, game });
  if (teams) return `${teams.map((t) => t.toUpperCase()).sort().join("-")}|${startsAt?.slice(0, 13) ?? "?"}`;
  if (game) return `game|${game.id}`;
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

/** What a row knows about when its number went up, to hand on. */
const upWhen = (r: { since?: string; early?: boolean }): Pick<PickCandidate, "since" | "early"> => ({
  ...(r.since ? { since: r.since } : {}),
  ...(r.early ? { early: true } : {}),
});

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
        was: r.was == null ? null : leg.side === "over" ? r.was : 1 - r.was,
        ...upWhen(r),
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
    const oneWay = r.sides?.length === 1;
    const c: PickCandidate = {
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
      ...(r.game ? { game: r.game } : {}),
      gameKey: gameKey(r.team, r.opponent, r.startsAt, r.player, r.game),
      fair: r.fair,
      counted: r.counted ?? sheetCounted(r.fair),
      se: r.se ?? SHEET_SD,
      basis: r.basis ?? "sheet",
      number: r.extra?.number ?? null,
      moved: r.extra?.moved ?? false,
      opened: r.extra?.opened ?? null,
      lineAsOf: r.seenAt ?? sheet.generatedAt ?? sheet.fetchedAt,
      was: r.was == null ? null : r.side === "over" ? r.was : 1 - r.was,
      ...upWhen(r),
      books: r.books,
      // A line the extra books priced is as old as their read, not the sheet's.
      pricesAsOf: r.pricesAsOf ?? sheet.pricesAsOf,
      source: "cheatsheet",
      rowId: r.id ?? null,
      adjusted: r.adjustedPayout,
      ...(r.sides ? { oneWay } : {}),
      open: r.open ?? null,
      sheetFair: r.sheetFair,
    };
    // The likelier side isn't always one PrizePicks offers.
    out.push(oneWay && r.sides![0] !== r.side ? otherSide(c) : c);
  }
  return out;
}

const time = (iso: string | null) => {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) ? t : 0;
};

/**
 * True when `a` is the better-priced copy: sportsbooks before the cheat sheet alone, then the one that knows its
 * number was up before the prices were read, then newer prices.
 */
const betterPriced = (a: PickCandidate, b: PickCandidate) => {
  if (a.basis !== b.basis && (a.basis === "books" || b.basis === "books")) return a.basis === "books";
  if (Boolean(a.early) !== Boolean(b.early) && (a.early ? b : a).since) return !a.early;
  return time(a.pricesAsOf) > time(b.pricesAsOf);
};

/** The earlier of two times a number was up by: the closer to when it went up. */
const upBy = (a: string | undefined, b: string | undefined) => (a && b ? (time(a) <= time(b) ? a : b) : (a ?? b));

/**
 * When PrizePicks was last seen with a number, whichever source saw it. One that can't say what the
 * pick was worth then confirms the number all the same: an older chance only counts if it was good.
 */
const lastSeen = (latest: PickCandidate, earlier: PickCandidate): Pick<PickCandidate, "lineAsOf" | "was"> => ({
  lineAsOf: latest.lineAsOf,
  was: latest.was ?? (earlier.was != null && Math.max(earlier.was, 1 - earlier.was) >= WORTH ? earlier.was : null),
});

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
    const since = upBy(base.since, other.since);
    out.set(c.key, {
      ...base,
      rowId: base.rowId ?? other.rowId,
      adjusted: base.adjusted ?? other.adjusted,
      ...lastSeen(latest, earlier),
      ...(since ? { since } : {}),
      oneWay: latest.oneWay ?? earlier.oneWay,
      // A board price and the cheat sheet's first price come from different methods, so only compare like with like.
      open: base.source === "cheatsheet" ? (base.open ?? null) : null,
    });
  }
  const prop = (c: PickCandidate) => `${c.league.toUpperCase()}|${normName(c.player)}|${normName(c.stat)}|${c.gameKey}`;
  const newest = new Map<string, PickCandidate>();
  for (const c of out.values()) {
    const prev = newest.get(prop(c));
    if (!prev || time(c.lineAsOf ?? null) > time(prev.lineAsOf ?? null)) newest.set(prop(c), c);
  }
  const only = new Map([...out.values()].filter((c) => c.oneWay).map((c) => [c.propKey, c.side]));
  return [...out.values()].flatMap((c) => {
    const n = newest.get(prop(c))!;
    const later = time(n.lineAsOf ?? null) > time(c.lineAsOf ?? null);
    if ((later && c.line !== n.line) || (only.get(c.propKey) ?? c.side) !== c.side) return [];
    // The cheat sheet lists one side, but seeing the number confirms it for both.
    return [later ? { ...c, ...lastSeen(c.side === n.side ? n : otherSide(n), c) } : c];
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
  /** Fewer books than it takes to believe it (see BOOKS_NEEDED), but at least one. */
  | "one_book"
  | "no_books"
  | "stale_prices"
  | "price_time_unknown"
  /** It looks good, but only by prices from before PrizePicks put its number up. */
  | "moved_since"
  /** PrizePicks' number was last seen too long ago, or before the prices that make the pick good: it has probably changed. */
  | "old_line"
  /** The injury report says the player may miss the game, or another goalie starts. */
  | "may_not_play"
  | "below_threshold";

export interface PickOutcome {
  pick: ScoredPick | null;
  pair: PickPair | null;
  /**
   * Without a pick: the most likely line that passes every check except the
   * bar (four or more books, recent prices). Below break-even, so a lean, not a bet.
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

/**
 * Sportsbooks it takes to believe a pick. What four or more agree on comes true: 7,207 of PrizePicks' last
 * numbers (119 NBA games, Dec 1 to 20, 2026) went the way they leaned at least as often as they said. Where
 * two or three did, lines called 55 in 100 hit 40 (of 52), and against one or two books' prices 828 lines
 * that looked good (424 games, from Oct 20) hit 51.
 */
export const BOOKS_NEEDED = 4;
/**
 * Tennis is priced from two, one of them Pinnacle, whose chances for it moved by less than half a point on average from
 * half a day ahead (838 matches, autumn 2026). So are first-quarter points, from the two they were tested on (see
 * lib/first-quarter).
 */
export const booksNeeded = ({ league, stat }: Pick<PickCandidate, "league" | "stat">): number => (league.toUpperCase() === "TENNIS" || isFirstQuarter(stat) ? 2 : BOOKS_NEEDED);
/** The rule for the pages: "a pick needs …". */
export const ENOUGH_BOOKS = `${BOOKS_NEEDED} or more books (2 in tennis and for first-quarter points)`;
export const PICK_DEFAULTS = { horizonHours: 36 } as const;

/** `age`: how much of its usable time the price has used up (see ageShare in pricing/fresh). */
export function confidenceOf(books: number, cushion: number, age: number | null): PickConfidence {
  if (books >= BOOKS_NEEDED + 1 && cushion >= 0.03 && age != null && age <= 0.5) return "high";
  if (books >= BOOKS_NEEDED && cushion >= 0.015) return "medium";
  return "low";
}

/** Sportsbooks behind a chance, for confidence: none when only the cheat sheet prices it. */
export const booksBehind = (c: Pick<PickCandidate, "basis" | "books">): number => (c.basis === "sheet" ? 0 : c.books.length);

/** Lines that pass every check except the bar: four or more books, recent prices, starting in the window, nobody who may not play. Most likely first. */
export function usableCandidates(candidates: PickCandidate[], opts: PickOptions): ScoredPick[] {
  const out = choosePickInternals(candidates, opts);
  return out.scored.filter((c) => {
    const r = out.failure(c);
    return r === null || r === "below_threshold";
  });
}

/** What 55 in 100 by prices from before a number went up counts for (see EARLY_KEEPS in pricing/trust). */
const WORTH_EARLY = leaning(WORTH, EARLY_KEEPS);

/** It would be good, but its prices are from before PrizePicks put the number up. It takes newer ones to tell, and most like it turn out not to be. */
export const goodOnOldPrices = (c: { fair: number; counted?: number | null; early?: boolean }): boolean => c.early === true && countedOf(c) >= WORTH_EARLY;

/** Starts after now and inside the window. */
export function inWindow(c: Pick<PickCandidate, "startsAt">, opts: Pick<PickOptions, "now" | "horizonHours">): boolean {
  const start = Date.parse(c.startsAt ?? "");
  return Number.isFinite(start) && start > opts.now && start <= opts.now + (opts.horizonHours ?? PICK_DEFAULTS.horizonHours) * 3600_000;
}

/** Whether a pick was about as good when PrizePicks' number was last read: what makes it good isn't news since. */
export const wasGood = (c: PickCandidate): boolean => c.was != null && c.was >= Math.min(WORTH, countedOf(c) - 0.015);

/** It only turned good after PrizePicks was last seen with the number, which it has mostly changed since (see numberHolds). */
export const turnedGood = (c: PickCandidate): boolean => c.was != null && countedOf(c) >= WORTH && !wasGood(c);

/**
 * Whether PrizePicks' number can be counted on at all. It follows the sportsbooks', so a pick that turned
 * good after the number was read is mostly one PrizePicks has changed since: on Dec 16, 2026, six of six
 * seen again had been. Where there's no telling what it was worth then, half an hour is the limit. A pick
 * that was good all along can still go in an entry for an hour, but it isn't called good for that long:
 * see judge in lib/plain.
 */
export function numberHolds(c: PickCandidate, now: number): boolean {
  const sameNumber = c.number == null || c.number === c.line;
  if (!Number.isFinite(Date.parse(c.lineAsOf ?? ""))) return sameNumber;
  const good = countedOf(c) >= WORTH;
  if (!stillUp(c.lineAsOf, c.startsAt, now)) return sameNumber && !good;
  return !good || (c.was == null ? seenOnList(c.lineAsOf, now) : wasGood(c));
}

/** The first check a line fails, or null when it passes them all. */
export function missReason(c: PickCandidate, opts: Omit<PickOptions, "pairMultiplier">): MissReason | null {
  if (c.books.length < (opts.minBooks ?? booksNeeded(c))) return c.books.length === 0 ? "no_books" : "one_book";
  if (!Number.isFinite(Date.parse(c.pricesAsOf ?? ""))) return "price_time_unknown";
  const fresh = { now: opts.now, startsAt: c.startsAt };
  if (!isCurrent(c.pricesAsOf, fresh)) return "stale_prices";
  if (goodOnOldPrices(c)) return "moved_since";
  if (!numberHolds(c, opts.now)) return "old_line";
  if (!opts.anyHealth && mayNotPlay(c)) return "may_not_play";
  if (countedOf(c) < opts.threshold) return "below_threshold";
  return null;
}

/** The cheat sheet lists one side of a line. When the other is the one to show, that's the one to go by. */
export function likelierSides(candidates: PickCandidate[]): PickCandidate[] {
  const listed = new Set(candidates.map((c) => c.key));
  return candidates.flatMap((c) => {
    const to = sideToShow(c);
    if (!listed.has(to.key)) return [to];
    // With both listed each stands for itself, except the one the desk doesn't turn to.
    const keep = keptSide(c);
    return keep && c.side !== keep ? [] : [c];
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
    moved_since: 0,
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
 * the bar if any does, else the most likely line four or more books agree on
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
  /** Lines enough books price, with recent prices, starting in the window. */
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
