import { gameKey, normName, propKey } from "@/lib/pick";
import type { PricedRow } from "@/lib/pricing/price-row";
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
  /** No-vig chance of More from books pricing this exact line. Null when no book does. */
  market: number | null;
  books: string[];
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
      pricesAsOf: r.fair != null ? sheet.pricesAsOf : null,
      source: "cheatsheet",
    });
  }
  return out;
}

const t = (iso: string | null) => {
  const v = Date.parse(iso ?? "");
  return Number.isFinite(v) ? v : 0;
};

/** One line per player, stat, number and tier: the one with a market price, newer prices first. */
export function mergeAltLines(lists: AltLine[][]): AltLine[] {
  const out = new Map<string, AltLine>();
  for (const l of lists.flat()) {
    const prev = out.get(l.key);
    if (!prev) {
      out.set(l.key, l);
      continue;
    }
    const better = (l.market != null && prev.market == null) || (l.market != null && prev.market != null && t(l.pricesAsOf) > t(prev.pricesAsOf));
    if (better) out.set(l.key, { ...l, team: l.team ?? prev.team, opponent: l.opponent ?? prev.opponent });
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
  /** No-vig chance of More at that line. */
  over: number;
  books: string[];
}

export const anchorKey = (league: string, player: string, stat: string) => `${league}|${normName(player)}|${normName(stat)}`;

/** Every priced line per league, player and stat, from saved boards (any tier) and the cheat sheet (either side). */
export function marketAnchors(priced: PricedRow[], sheets: CheatSheet[]): Map<string, MarketAnchor[]> {
  const out = new Map<string, MarketAnchor[]>();
  const put = (k: string, a: MarketAnchor) => {
    const list = out.get(k) ?? [];
    // One anchor per line: the one more books agree on.
    const i = list.findIndex((x) => x.line === a.line);
    if (i < 0) list.push(a);
    else if (a.books.length > list[i]!.books.length) list[i] = a;
    out.set(k, list);
  };
  for (const p of priced) {
    if (!p.fair || p.started) continue;
    put(anchorKey(p.row.league, p.row.player, p.row.stat), { line: p.row.line, over: p.fair.over, books: p.fair.books });
  }
  for (const s of sheets) {
    for (const r of s.rows) {
      if (r.fair == null || !r.books.length) continue;
      put(anchorKey(r.league, r.player, r.stat), { line: r.line, over: r.side === "over" ? r.fair : 1 - r.fair, books: r.books });
    }
  }
  return out;
}

/**
 * The anchor to read an alternate line from: two or more books if any, then
 * the closest line (the shape assumption matters less over a short distance).
 */
export function bestAnchor(anchors: MarketAnchor[] | undefined, line: number): MarketAnchor | null {
  if (!anchors?.length) return null;
  const usable = anchors.filter((a) => a.line !== line && a.over > 0.03 && a.over < 0.97);
  const pool = usable.some((a) => a.books.length >= 2) ? usable.filter((a) => a.books.length >= 2) : usable;
  return [...pool].sort((a, b) => Math.abs(a.line - line) - Math.abs(b.line - line) || b.books.length - a.books.length)[0] ?? null;
}
