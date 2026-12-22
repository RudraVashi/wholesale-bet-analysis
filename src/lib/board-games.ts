import { behindOf, type Behind } from "@/lib/behind";
import { withoutPrice } from "@/lib/cheat-sheet";
import { goodOnOldPrices, normName, propKey } from "@/lib/pick";
import type { Confidence, FairEstimate } from "@/lib/pricing/fair";
import { crossedLines, type Rung } from "@/lib/pricing/ladder";
import { fairAsOf, rowSpread, type PickemLeg, type PricedRow } from "@/lib/pricing/price-row";
import { SHEET_SD, sheetCounted } from "@/lib/pricing/trust";
import type { CheatRow, CheatSheet, PropRow, SlotRead } from "@/lib/types";

/**
 * The Board by game. Lines come from three places, and each is labelled:
 *  - "compare": the paid board page (/compare, 5 credits per 100 rows) with live book prices;
 *  - "slot": a game time's standard lines (/projections, 1 credit per 100) priced by the extra books;
 *  - "sheet": the free cheat sheet (no credits), top props only, one side each: the one the extra
 *    books favour when they price the line, else the sheet's own pick.
 */
export type LineSource = "compare" | "slot" | "sheet";

export interface SheetInfo {
  row: CheatRow;
  generatedAt: string | null;
  pricesAsOf: string | null;
}

export interface BoardLine extends PricedRow {
  source: LineSource;
  /** Free cheat-sheet lines only. */
  sheet?: SheetInfo;
  /** The older number this line replaced, when PrizePicks moved it since another source saw it. */
  moved?: { from: number; source: LineSource; at: string | null };
  /** Its price was taken off: it couldn't be right next to a better-backed one at another of the player's numbers. */
  crossed?: boolean;
}

const MIN = 60_000;
/**
 * A game time's read asks for lines starting from 5 minutes before it to 15 minutes after:
 * PrizePicks lists some of a game's lines 10 minutes later than the rest.
 */
export const SLOT_BEFORE_MS = 5 * MIN;
export const SLOT_AFTER_MS = 15 * MIN;
/** Games starting within this of a slot's first game share its read. */
const SLOT_JOIN_MS = 5 * MIN;
/** Lines of the same two teams starting further apart than this are different games. */
const SAME_GAME_MS = 6 * 3600_000;

const ms = (iso: string | null | undefined) => {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) ? t : null;
};

/** The window one game time's read asks the API for. */
export function slotWindow(startsAt: string): { from: string; to: string } | null {
  const t = ms(startsAt);
  if (t == null) return null;
  return { from: new Date(t - SLOT_BEFORE_MS).toISOString(), to: new Date(t + SLOT_AFTER_MS).toISOString() };
}

/** A line only the cheat sheet prices is never better than low: next to the books' closing prices its chances were mostly error. */
function sheetConfidence(r: CheatRow): Confidence {
  if (r.basis !== "books") return "low";
  return r.books.length >= 3 ? "high" : r.books.length === 2 ? "medium" : "low";
}

/**
 * A free cheat-sheet line as a Board line, as the server priced it (see priceSheetRow). Only
 * its favoured side is offered. Its row id is the one a Pick of the Day leg from the sheet
 * gets (PrizePicks' own once the whole board has shown it), so the slip treats both as the same pick.
 */
export function sheetLine(r: CheatRow, sheet: CheatSheet, breakEven: number | null, now: number): BoardLine {
  const id = r.id ?? `sheet:${propKey(r.player, r.stat, r.line)}|${r.side}`;
  const standard = r.tier === "standard";
  const be = standard ? breakEven : null;
  let fair: FairEstimate | null = null;
  const legs: PickemLeg[] = [];
  if (r.fair != null) {
    const over = r.side === "over" ? r.fair : 1 - r.fair;
    fair = {
      line: r.line,
      over,
      under: 1 - over,
      method: r.extra?.moved ? "moved" : "exact",
      sources: [],
      books: r.books,
      confidence: sheetConfidence(r),
      se: r.se ?? SHEET_SD,
      outliers: [],
      typical: r.extra?.number ?? null,
    };
    const counted = r.counted ?? (standard ? sheetCounted(r.fair) : r.fair);
    legs.push({ side: r.side, fair: r.fair, counted, edge: be != null ? counted - be : null });
  }
  const row: PropRow = {
    id,
    league: r.league,
    player: r.player,
    team: r.team,
    opponent: r.opponent,
    ...(r.game ? { game: r.game } : {}),
    stat: r.stat,
    period: "Full game",
    line: r.line,
    tier: r.tier,
    // What this desk offers from the sheet (the side it prices), which is what PrizePicks allows only when the board says so.
    canMore: r.side === "over",
    canLess: r.side === "under",
    startsAt: r.startsAt,
    observedAt: r.seenAt ?? sheet.generatedAt ?? sheet.fetchedAt,
    ...(r.since ? { since: r.since } : {}),
    ...(r.early ? { early: true } : {}),
    fixtureId: null,
    playerId: null,
    matched: r.fair != null,
    unmatchedReason: r.fair == null ? "no_book_price" : null,
    quotes: [],
    opened: r.extra?.opened ?? null,
    api: { noVig: null, novigFair: null },
  };
  const start = ms(r.startsAt);
  return {
    row,
    fair,
    breakEven: be,
    legs,
    bestLeg: legs[0] ?? null,
    opportunities: [],
    bestBet: null,
    started: start != null && start <= now,
    source: "sheet",
    sheet: { row: r, generatedAt: sheet.generatedAt, pricesAsOf: r.pricesAsOf ?? sheet.pricesAsOf },
  };
}

/** When the prices behind a line's chance were read. */
export const pricedAt = (l: BoardLine): string | null => (l.sheet ? l.sheet.pricesAsOf : fairAsOf(l));

/**
 * How far the books have moved past a standard line, on the side the desk likes. Null when they
 * haven't, the game has started, the number is newer than their prices, or it's a goblin's or
 * demon's (set away from the books' on purpose).
 */
export function lineBehind(l: BoardLine): Behind | null {
  if (l.started || l.row.early || l.row.tier !== "standard" || !l.bestLeg || !l.fair) return null;
  return behindOf({
    side: l.bestLeg.side,
    chance: l.bestLeg.fair,
    line: l.row.line,
    number: l.fair.typical,
    opened: l.row.opened,
  });
}

/** A line's edge, unless it only looks good by prices from before PrizePicks put the number up: then nobody knows it yet (see goodOnOldPrices in lib/pick). */
export const sureEdge = (l: BoardLine): number | null =>
  l.bestLeg && goodOnOldPrices({ ...l.bestLeg, early: l.row.early }) ? null : (l.bestLeg?.edge ?? null);

/** One standard line per player and stat; goblins and demons are one row per number. */
function lineKey(r: PropRow): string {
  const base = `${r.league.toUpperCase()}|${normName(r.player)}|${normName(r.stat)}`;
  return r.tier === "standard" ? `${base}|standard` : `${base}|${r.tier}|${r.line}`;
}

const RANK: Record<LineSource, number> = { compare: 3, slot: 2, sheet: 1 };

/**
 * One line per prop across the sources. The newest sighting sets the number (an older
 * source may hold a line PrizePicks has since moved). Among sources at that number one
 * with a fair price wins, then the one with the most prices behind it; it takes the
 * newest sighting's time, since a later source seeing the same number confirms it. Each
 * player's numbers are then checked against one another.
 */
export function mergeLines(lists: BoardLine[][]): BoardLine[] {
  const groups = new Map<string, BoardLine[]>();
  for (const l of lists.flat()) {
    const k = lineKey(l.row);
    const g = groups.get(k);
    if (g) g.push(l);
    else groups.set(k, [l]);
  }
  const out: BoardLine[] = [];
  for (const g of groups.values()) {
    const newest = g.reduce((a, b) => ((ms(b.row.observedAt) ?? 0) > (ms(a.row.observedAt) ?? 0) ? b : a));
    const atNumber = g.filter((l) => l.row.line === newest.row.line);
    const score = (l: BoardLine) => (l.fair ? 10 : 0) + RANK[l.source];
    const pick = atNumber.reduce((a, b) => (score(b) > score(a) ? b : a));
    const best =
      newest.row.observedAt !== pick.row.observedAt ? { ...pick, row: { ...pick.row, observedAt: newest.row.observedAt } } : pick;
    const older = g
      .filter((l) => l.row.line !== best.row.line)
      .reduce<BoardLine | null>((a, b) => (!a || (ms(b.row.observedAt) ?? 0) > (ms(a.row.observedAt) ?? 0) ? b : a), null);
    out.push(older ? { ...best, moved: { from: older.row.line, source: older.source, at: older.row.observedAt } } : best);
  }
  return settleLines(out);
}

/** The line's price on its player's ladder: the counted chance of More. */
function rungOf(l: BoardLine): Rung | null {
  if (!l.fair) return null;
  const leg = l.legs[0];
  const over = !leg ? l.fair.over : leg.side === "over" ? leg.counted : 1 - leg.counted;
  return { line: l.row.line, over, books: l.fair.books, basis: l.sheet ? (l.sheet.row.basis ?? "sheet") : "books", standard: l.row.tier === "standard" };
}

/** Takes the price off any line that can't be right next to a better-backed one, so no easier number is rated less likely than a harder one (see pricing/ladder). */
function settleLines(lines: BoardLine[]): BoardLine[] {
  const crossed = crossedLines(lines, { at: (l) => l.row, rung: rungOf, spread: (l) => rowSpread(l.row) });
  if (!crossed.size) return lines;
  return lines.map((l) =>
    crossed.has(l)
      ? { ...l, fair: null, legs: [], bestLeg: null, crossed: true, ...(l.sheet ? { sheet: { ...l.sheet, row: withoutPrice(l.sheet.row) } } : {}) }
      : l,
  );
}

export interface Game {
  /** Stable for the day: league, both sides and the start hour. */
  key: string;
  league: string;
  /** Both sides, alphabetical; one when the opponent isn't known, and a player when no team is. */
  sides: string[];
  label: string;
  /** Earliest start among its lines. */
  startsAt: string | null;
  started: boolean;
  lines: BoardLine[];
}

function sidesOf(r: PropRow): string[] {
  const named = (r.team || r.opponent ? [r.team, r.opponent] : (r.game?.teams ?? [])).map((x) => x?.trim()).filter((x): x is string => Boolean(x));
  if (named.length === 0) return [r.player];
  const unique = new Map(named.map((x) => [normName(x), x]));
  return [...unique.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, x]) => x);
}

function makeGame(league: string, sides: string[], lines: BoardLine[], now: number): Game {
  const starts = lines.map((l) => ms(l.row.startsAt)).filter((t): t is number => t != null);
  const first = starts.length ? Math.min(...starts) : null;
  const startsAt = first != null ? new Date(first).toISOString() : null;
  const players = [...new Set(lines.map((l) => l.row.player))].sort((a, b) => a.localeCompare(b));
  // Teams nobody names: known by whoever is in it.
  const nameless = sides.length === 1 && players.includes(sides[0]!) && players.length > 1;
  if (nameless) sides = [players[0]!];
  return {
    key: `${league}|${sides.map(normName).join("|")}|${startsAt?.slice(0, 13) ?? "?"}`,
    league,
    sides,
    label: nameless ? `${sides[0]}'s game` : sides.join(" vs "),
    startsAt,
    started: first != null && first <= now,
    lines,
  };
}

/** Lines grouped into games (the same two sides, starting within 6 hours), soonest first. */
export function groupGames(lines: BoardLine[], now: number): Game[] {
  const pairs = new Map<string, { league: string; sides: string[]; lines: BoardLine[] }>();
  for (const l of lines) {
    const sides = sidesOf(l.row);
    const league = l.row.league.toUpperCase();
    const { team, opponent, game } = l.row;
    const k = game && !game.teams && !team && !opponent ? `${league}|game|${game.id}` : `${league}|${sides.map(normName).join("|")}`;
    const p = pairs.get(k);
    if (p) p.lines.push(l);
    else pairs.set(k, { league, sides, lines: [l] });
  }
  const games: Game[] = [];
  for (const p of pairs.values()) {
    const sorted = [...p.lines].sort((a, b) => (ms(a.row.startsAt) ?? Infinity) - (ms(b.row.startsAt) ?? Infinity));
    let cur: BoardLine[] = [];
    let first: number | null = null;
    for (const l of sorted) {
      const t = ms(l.row.startsAt);
      if (cur.length && t != null && first != null && t - first > SAME_GAME_MS) {
        games.push(makeGame(p.league, p.sides, cur, now));
        cur = [];
        first = null;
      }
      if (first == null) first = t;
      cur.push(l);
    }
    if (cur.length) games.push(makeGame(p.league, p.sides, cur, now));
  }
  return games.sort(
    (a, b) => (ms(a.startsAt) ?? Infinity) - (ms(b.startsAt) ?? Infinity) || a.label.localeCompare(b.label),
  );
}

export interface Slot {
  /** The first game's start: what a read for these games asks for. */
  startsAt: string;
  from: string;
  to: string;
  games: Game[];
}

/**
 * Games still to start, grouped by start time. The API can't read one game, only lines
 * starting in a window, so one read covers every game in its slot.
 */
export function slotsOf(games: Game[]): Slot[] {
  const timed = games
    .filter((g) => g.startsAt && !g.started)
    .sort((a, b) => (ms(a.startsAt) ?? 0) - (ms(b.startsAt) ?? 0));
  const out: Slot[] = [];
  for (const g of timed) {
    const t = ms(g.startsAt)!;
    const last = out[out.length - 1];
    if (last && t - ms(last.startsAt)! <= SLOT_JOIN_MS) {
      last.games.push(g);
      continue;
    }
    const w = slotWindow(g.startsAt!)!;
    out.push({ startsAt: g.startsAt!, ...w, games: [g] });
  }
  return out;
}

/** The saved read covering a game's start time, if any. */
export function readFor(game: Game, reads: SlotRead[]): SlotRead | null {
  const t = ms(game.startsAt);
  if (t == null) return null;
  return reads.find((r) => (ms(r.from) ?? Infinity) <= t && t < (ms(r.to) ?? -Infinity)) ?? null;
}

/**
 * How many of a read's lines are this game's. PrizePicks sends lines in its own order, not
 * game by game, so one page of a shared start time can be all one game's.
 */
export function loadedFor(game: Game, read: SlotRead): number {
  const key = game.sides.map(normName).join("|");
  return read.rows.filter(
    (r) => r.league.toUpperCase() === game.league && sidesOf(r).map(normName).join("|") === key,
  ).length;
}

/** Lines per source, for a game's header. */
export function sourceCounts(lines: BoardLine[]): Record<LineSource, number> {
  const out: Record<LineSource, number> = { compare: 0, slot: 0, sheet: 0 };
  for (const l of lines) out[l.source] += 1;
  return out;
}
