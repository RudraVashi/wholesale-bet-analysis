import { countedOf, normName } from "@/lib/pick";
import { evaluateEntry, type EntryEval } from "@/lib/pricing/pickem";
import type { PayoutEntry, PayoutTable } from "@/lib/types";

/**
 * The best PrizePicks entry the priced lines can fill. Power and Flex payouts
 * only grow as legs get more likely, so the best N legs are the N most likely
 * ones by counted chance (the market's, less price noise): one per player, and by
 * default one per game so legs don't move together.
 * PrizePicks needs picks from at least two teams, so the last pick never leaves
 * the whole entry on one team. Callers pass lines already checked for books,
 * freshness and start time.
 */

export interface EntryLegInput {
  key: string;
  player: string;
  /** Same for every line in one game. */
  gameKey: string;
  /** The market's chance. */
  fair: number;
  /** The chance it's judged by (see countedOf); the market's when missing. */
  counted?: number;
  /** The player's team, when known (an entry needs two teams). */
  team?: string | null;
}

export interface BuiltLeg<T extends EntryLegInput> {
  c: T;
  /** Clears the entry's per-leg break-even by at least the edge threshold. */
  clears: boolean;
}

export interface BuiltEntry<T extends EntryLegInput> {
  entry: PayoutEntry;
  legs: BuiltLeg<T>[];
  /** Null when there aren't enough lines to fill the entry. */
  result: EntryEval | null;
  clearing: number;
}

export interface BuildOptions {
  minEdge: number;
  /** At most one leg per game. */
  oneGamePerLeg: boolean;
}

/** Every leg on one known team. */
export function oneTeam(legs: { team?: string | null }[]): boolean {
  const first = legs[0]?.team?.toUpperCase();
  return legs.length >= 2 && Boolean(first) && legs.every((l) => l.team?.toUpperCase() === first);
}

/** Most likely first, one per player (and per game when asked), from at least two teams. */
export function rankLegs<T extends EntryLegInput>(cands: T[], opts: BuildOptions, limit = Infinity): T[] {
  const pool = [...cands].sort((a, b) => countedOf(b) - countedOf(a));
  const out: T[] = [];
  const players = new Set<string>();
  const games = new Set<string>();
  for (const c of pool) {
    if (out.length >= limit) break;
    const player = normName(c.player);
    if (players.has(player)) continue;
    if (opts.oneGamePerLeg && games.has(c.gameKey)) continue;
    if (out.length === limit - 1 && oneTeam([...out, c])) continue;
    out.push(c);
    players.add(player);
    games.add(c.gameKey);
  }
  return out;
}

export function buildEntry<T extends EntryLegInput>(cands: T[], entry: PayoutEntry, opts: BuildOptions): BuiltEntry<T> {
  const legs = rankLegs(cands, opts, entry.picks).map((c) => ({ c, clears: countedOf(c) - entry.breakEven >= opts.minEdge }));
  return {
    entry,
    legs,
    result: legs.length === entry.picks ? evaluateEntry(legs.map((l) => countedOf(l.c)), entry) : null,
    clearing: legs.filter((l) => l.clears).length,
  };
}

/** The best entry of every type and size the lines can fill, highest EV first. */
export function bestEntries<T extends EntryLegInput>(cands: T[], table: PayoutTable, opts: BuildOptions): BuiltEntry<T>[] {
  return table.entries
    .map((e) => buildEntry(cands, e, opts))
    .filter((b) => b.result)
    .sort((a, b) => b.result!.ev - a.result!.ev);
}
