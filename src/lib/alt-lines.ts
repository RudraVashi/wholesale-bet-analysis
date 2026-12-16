import { gameKey, normName, propKey } from "@/lib/pick";
import { ladders, sameGame, settle, type Rung } from "@/lib/pricing/ladder";
import { distance, MAX_DISTANCE, moveChance, spreadFor } from "@/lib/pricing/move";
import { isFullGame, type PricedRow } from "@/lib/pricing/price-row";
import { sheetCounted } from "@/lib/pricing/trust";
import type { CheatRow, CheatSheet } from "@/lib/types";

/**
 * Goblin and demon lines: PrizePicks' alternate lines. A goblin sits below
 * the standard line (easier, pays less), a demon above it (harder, pays more).
 * Both are More only, and PrizePicks doesn't publish what they pay.
 */

export type AltTier = "goblin" | "demon";

export interface AltLine {
  key: string;
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  stat: string;
  line: number;
  tier: AltTier;
  startsAt: string | null;
  gameKey: string;
  /** No-vig chance of More at this number: the books' own price, or theirs moved here from another number. Null when no book prices it. */
  market: number | null;
  /** The books behind `market`. */
  books: string[];
  /** Why the cheat sheet's own chance isn't used, when it gave one (see CheatRow). Only on lines with no price. */
  unused?: CheatRow["unused"];
  /** Who set `market`: sportsbooks, or only the free cheat sheet. Null when unpriced. */
  basis: "books" | "sheet" | null;
  /** The number the books hang, and whether none of them hangs this one. */
  number: number | null;
  moved: boolean;
  pricesAsOf: string | null;
  source: "board" | "cheatsheet";
}

const isAlt = (t: string): t is AltTier => t === "goblin" || t === "demon";

/** Full games only, like the history they're set beside. */
export function altLinesFromBoard(priced: PricedRow[], pricesAsOf: string | null): AltLine[] {
  const out: AltLine[] = [];
  for (const p of priced) {
    const r = p.row;
    if (!isAlt(r.tier) || p.started || r.canMore === false || !isFullGame(r.period)) continue;
    out.push({
      key: `${propKey(r.player, r.stat, r.line)}|${r.tier}`,
      league: r.league,
      player: r.player,
      team: r.team,
      opponent: r.opponent,
      stat: r.stat,
      line: r.line,
      tier: r.tier,
      startsAt: r.startsAt,
      gameKey: gameKey(r.team, r.opponent, r.startsAt, r.player),
      market: p.fair?.over ?? null,
      books: p.fair?.books ?? [],
      basis: p.fair ? "books" : null,
      number: p.fair?.typical ?? null,
      moved: p.fair != null && p.fair.method !== "exact",
      pricesAsOf: p.fair ? pricesAsOf : null,
      source: "board",
    });
  }
  return out;
}

export function altLinesFromCheatSheet(sheet: CheatSheet): AltLine[] {
  const out: AltLine[] = [];
  for (const r of sheet.rows) {
    if (!isAlt(r.tier) || r.side !== "over") continue;
    out.push({
      key: `${propKey(r.player, r.stat, r.line)}|${r.tier}`,
      league: r.league,
      player: r.player,
      team: r.team,
      opponent: r.opponent,
      stat: r.stat,
      line: r.line,
      tier: r.tier,
      startsAt: r.startsAt,
      gameKey: gameKey(r.team, r.opponent, r.startsAt, r.player),
      market: r.fair,
      books: r.fair == null ? [] : r.books,
      ...(r.fair == null && r.unused ? { unused: r.unused } : {}),
      basis: r.fair == null ? null : (r.basis ?? "sheet"),
      number: r.extra?.number ?? null,
      moved: r.extra?.moved ?? false,
      pricesAsOf: r.fair != null ? (r.pricesAsOf ?? sheet.pricesAsOf) : null,
      source: "cheatsheet",
    });
  }
  return out;
}

const t = (iso: string | null) => {
  const v = Date.parse(iso ?? "");
  return Number.isFinite(v) ? v : 0;
};

/** How good a line's price is: sportsbooks', then the cheat sheet's alone, then none. */
const priceRank = (l: AltLine) => (l.market == null ? 0 : l.basis === "sheet" ? 1 : 2);

/** One line per player, stat, number and tier: the best-priced one, then the newer prices. */
export function mergeAltLines(lists: AltLine[][]): AltLine[] {
  const out = new Map<string, AltLine>();
  for (const l of lists.flat()) {
    const prev = out.get(l.key);
    if (!prev) {
      out.set(l.key, l);
      continue;
    }
    const gain = priceRank(l) - priceRank(prev);
    if (gain > 0 || (gain === 0 && l.market != null && t(l.pricesAsOf) > t(prev.pricesAsOf))) out.set(l.key, { ...l, team: l.team ?? prev.team, opponent: l.opponent ?? prev.opponent });
    else if (prev.market == null && l.unused) out.set(l.key, { ...prev, unused: l.unused });
  }
  return [...out.values()];
}

/** Players to look up, one per name. */
export function playersOf(lines: AltLine[]): { name: string; team: string | null }[] {
  const seen = new Map<string, { name: string; team: string | null }>();
  for (const l of lines) if (!seen.has(normName(l.player))) seen.set(normName(l.player), { name: l.player, team: l.team });
  return [...seen.values()];
}

// ---------------------------------------------------------------------------
// Anchors: lines the books do price, for reading the market's view of an
// alternate line nobody prices directly.

/** `over` is the no-vig chance of More at that line; for a standard line only the cheat sheet prices, what the desk counts of it. */
export interface MarketAnchor extends Rung {
  startsAt?: string | null;
}

const anchorRank = (a: MarketAnchor) => (a.basis === "books" ? 100 : 0) + a.books.length;

export const anchorKey = (league: string, player: string, stat: string) => `${league}|${normName(player)}|${normName(stat)}`;

/** Every priced line per league, player and stat, from saved boards (any tier) and the cheat sheet (either side). */
export function marketAnchors(priced: PricedRow[], sheets: CheatSheet[]): Map<string, MarketAnchor[]> {
  const out = new Map<string, MarketAnchor[]>();
  const put = (k: string, a: MarketAnchor) => {
    const list = out.get(k) ?? [];
    // One anchor per line and game: sportsbooks' before the sheet's alone, then the one more books agree on.
    const i = list.findIndex((x) => x.line === a.line && sameGame(x.startsAt, a.startsAt));
    if (i < 0) list.push(a);
    else if (anchorRank(a) > anchorRank(list[i]!)) list[i] = a;
    out.set(k, list);
  };
  for (const p of priced) {
    if (!p.fair || p.started || !isFullGame(p.row.period)) continue;
    const { league, player, stat, line, tier, startsAt } = p.row;
    put(anchorKey(league, player, stat), { line, over: p.fair.over, books: p.fair.books, basis: "books", standard: tier === "standard", startsAt });
  }
  for (const s of sheets) {
    for (const r of s.rows) {
      if (r.fair == null || !r.books.length) continue;
      const basis = r.basis ?? "sheet";
      const p = basis === "books" || r.tier !== "standard" ? r.fair : (r.counted ?? sheetCounted(r.fair));
      put(anchorKey(r.league, r.player, r.stat), {
        line: r.line,
        over: r.side === "over" ? p : 1 - p,
        books: r.books,
        basis,
        standard: r.tier === "standard",
        startsAt: r.startsAt,
      });
    }
  }
  return out;
}

/**
 * The anchors to read an alternate line from, best first: sportsbooks' before the sheet's alone, two
 * or more books before one, then the closest line (the curve matters less over a short distance).
 */
export function anchorsFor(anchors: MarketAnchor[] | undefined, line: number): MarketAnchor[] {
  const grade = (a: MarketAnchor) => (a.basis === "books" ? 2 : 0) + (a.books.length >= 2 ? 1 : 0);
  return (anchors ?? [])
    .filter((a) => a.line !== line && a.over > 0.03 && a.over < 0.97)
    .sort((a, b) => grade(b) - grade(a) || Math.abs(a.line - line) - Math.abs(b.line - line) || b.books.length - a.books.length);
}

// ---------------------------------------------------------------------------
// The desk's chance for an alternate line

/** The chance of More the desk goes by, and what it rests on. */
export interface AltChance {
  chance: number;
  /**
   * "market": the books price the line, at its number or moved to it. "implied": read off another
   * line they price. "history": no price anywhere, only the player's games, which is weaker evidence.
   */
  from: "market" | "implied" | "history";
  /** The line an implied chance was read off. */
  anchor: MarketAnchor | null;
}

/** What a player's own games add where the prices run out. */
export interface AltLogs {
  /** Reads a chance off an anchor with the player's own spread: for stats with no tested one, and numbers too far to move a price to. */
  byLogs?: (a: MarketAnchor) => number | null;
  history?: number | null;
}

/**
 * The books' chance when there is one, however it's read; a player's history counts only when
 * there isn't. Tested on finished NBA games, adding history to a book's price didn't make it
 * any better. `fits` turns down a reading the rest of the ladder rules out, for the next best.
 */
export function altChance(
  l: Pick<AltLine, "league" | "stat" | "line" | "market">,
  anchors: MarketAnchor[] | undefined,
  { byLogs, history, fits = () => true }: AltLogs & { fits?: (chance: number) => boolean } = {},
): AltChance | null {
  if (l.market != null) return { chance: l.market, from: "market", anchor: null };
  const order = anchorsFor(anchors, l.line);
  const read = (how: (a: MarketAnchor) => number | null) =>
    order.flatMap((anchor): AltChance[] => {
      const chance = how(anchor);
      return chance == null ? [] : [{ chance, from: "implied", anchor }];
    });
  const s = spreadFor(l.league, l.stat);
  const moved = s ? read((a) => (distance(a.line, l.line, s) <= MAX_DISTANCE ? moveChance(a.line, a.over, l.line, s) : null)) : [];
  const readings = moved.length || !byLogs ? moved : read(byLogs);
  if (readings.length) return readings.find((r) => fits(r.chance)) ?? null;
  return history != null && fits(history) ? { chance: history, from: "history", anchor: null } : null;
}

/**
 * The desk's chance for every goblin and demon, a ladder at a time, so an easier number never comes
 * out less likely than a harder one. A line keeps its own price unless that can't be right next to
 * a better-backed one (see pricing/ladder). The rest are read off the prices that stand, nearest to
 * the best of them first, each one fitting between those already there. Keyed by line.
 */
export function altChances(lines: AltLine[], anchors: Map<string, MarketAnchor[]>, logsOf: (l: AltLine) => AltLogs = () => ({})): Map<string, AltChance | null> {
  const out = new Map<string, AltChance | null>();
  for (const ladder of ladders(lines, (l) => l)) {
    const { league, player, stat, startsAt } = ladder[0]!;
    const own = ladder.flatMap((l) => (l.market == null ? [] : [{ line: l.line, over: l.market, books: l.books, basis: l.basis ?? ("sheet" as const), key: l.key }]));
    // Pages show a line's own price, so at its number that's the one checked.
    const others = (anchors.get(anchorKey(league, player, stat)) ?? []).filter(
      (a) => sameGame(a.startsAt, startsAt) && (a.standard || !own.some((o) => o.line === a.line)),
    );
    const { stand } = settle<MarketAnchor & { key?: string }>([...others, ...own], spreadFor(league, stat));
    const set = stand.map((a) => ({ line: a.line, over: a.over }));
    const from = stand[0]?.line ?? 0;
    for (const l of [...ladder].sort((a, b) => Math.abs(a.line - from) - Math.abs(b.line - from))) {
      const c = altChance({ ...l, market: stand.some((a) => a.key === l.key) ? l.market : null }, stand, {
        ...logsOf(l),
        fits: (p) => set.every((s) => s.line === l.line || (s.line < l.line ? s.over >= p : s.over <= p)),
      });
      out.set(l.key, c);
      if (c) set.push({ line: l.line, over: c.chance });
    }
  }
  return out;
}
