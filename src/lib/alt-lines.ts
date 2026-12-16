import { gameKey, normName, propKey } from "@/lib/pick";
import { distance, MAX_DISTANCE, moveChance, spreadFor } from "@/lib/pricing/move";
import type { PricedRow } from "@/lib/pricing/price-row";
import { sheetCounted } from "@/lib/pricing/trust";
import type { CheatSheet } from "@/lib/types";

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
  books: string[];
  /** Who set `market`: sportsbooks, or only the free cheat sheet. Null when unpriced. */
  basis: "books" | "sheet" | null;
  /** The number the books hang, and whether none of them hangs this one. */
  number: number | null;
  moved: boolean;
  pricesAsOf: string | null;
  source: "board" | "cheatsheet";
}

const isAlt = (t: string): t is AltTier => t === "goblin" || t === "demon";

export function altLinesFromBoard(priced: PricedRow[], pricesAsOf: string | null): AltLine[] {
  const out: AltLine[] = [];
  for (const p of priced) {
    const r = p.row;
    if (!isAlt(r.tier) || p.started || r.canMore === false) continue;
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
      books: r.books,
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

export interface MarketAnchor {
  line: number;
  /** No-vig chance of More at that line. One only the cheat sheet prices is what the desk counts of it. */
  over: number;
  books: string[];
  basis: "books" | "sheet";
}

const anchorRank = (a: MarketAnchor) => (a.basis === "books" ? 100 : 0) + a.books.length;

export const anchorKey = (league: string, player: string, stat: string) => `${league}|${normName(player)}|${normName(stat)}`;

/** Every priced line per league, player and stat, from saved boards (any tier) and the cheat sheet (either side). */
export function marketAnchors(priced: PricedRow[], sheets: CheatSheet[]): Map<string, MarketAnchor[]> {
  const out = new Map<string, MarketAnchor[]>();
  const put = (k: string, a: MarketAnchor) => {
    const list = out.get(k) ?? [];
    // One anchor per line: sportsbooks' before the sheet's alone, then the one more books agree on.
    const i = list.findIndex((x) => x.line === a.line);
    if (i < 0) list.push(a);
    else if (anchorRank(a) > anchorRank(list[i]!)) list[i] = a;
    out.set(k, list);
  };
  for (const p of priced) {
    if (!p.fair || p.started) continue;
    put(anchorKey(p.row.league, p.row.player, p.row.stat), { line: p.row.line, over: p.fair.over, books: p.fair.books, basis: "books" });
  }
  for (const s of sheets) {
    for (const r of s.rows) {
      if (r.fair == null || !r.books.length) continue;
      const basis = r.basis ?? "sheet";
      const p = basis === "books" || r.tier !== "standard" ? r.fair : (r.counted ?? sheetCounted(r.fair));
      put(anchorKey(r.league, r.player, r.stat), { line: r.line, over: r.side === "over" ? p : 1 - p, books: r.books, basis });
    }
  }
  return out;
}

/**
 * The anchor to read an alternate line from: sportsbooks' before the sheet's alone, two or
 * more books before one, then the closest line (the curve matters less over a short distance).
 */
export function bestAnchor(anchors: MarketAnchor[] | undefined, line: number): MarketAnchor | null {
  if (!anchors?.length) return null;
  const usable = anchors.filter((a) => a.line !== line && a.over > 0.03 && a.over < 0.97);
  const grade = (a: MarketAnchor) => (a.basis === "books" ? 2 : 0) + (a.books.length >= 2 ? 1 : 0);
  const best = Math.max(...usable.map(grade));
  return (
    usable
      .filter((a) => grade(a) === best)
      .sort((a, b) => Math.abs(a.line - line) - Math.abs(b.line - line) || b.books.length - a.books.length)[0] ?? null
  );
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

/**
 * The books' chance when there is one, however it's read; a player's history counts only when
 * there isn't. Tested on finished NBA games, adding history to a book's price didn't make it
 * any better. `byLogs` reads a chance off an anchor with the player's own spread, for stats
 * with no tested one.
 */
export function altChance(
  l: Pick<AltLine, "league" | "stat" | "line" | "market">,
  anchors: MarketAnchor[] | undefined,
  opts: { byLogs?: (a: MarketAnchor) => number | null; history?: number | null } = {},
): AltChance | null {
  if (l.market != null) return { chance: l.market, from: "market", anchor: null };
  const anchor = bestAnchor(anchors, l.line);
  if (anchor) {
    const s = spreadFor(l.league, l.stat);
    const chance =
      s && distance(anchor.line, l.line, s) <= MAX_DISTANCE ? moveChance(anchor.line, anchor.over, l.line, s) : (opts.byLogs?.(anchor) ?? null);
    if (chance != null) return { chance, from: "implied", anchor };
  }
  return opts.history != null ? { chance: opts.history, from: "history", anchor: null } : null;
}
