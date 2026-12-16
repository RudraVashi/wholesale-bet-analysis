import { countedOf, normName, type ScoredPick } from "@/lib/pick";
import { evaluateEntry, type EntryEval } from "@/lib/pricing/pickem";
import type { PayoutEntry, PayoutTable } from "@/lib/types";

/**
 * The best PrizePicks entry the priced lines can fill. Power and Flex payouts
 * only grow as legs get more likely, so the best N legs are the N most likely
 * ones by counted chance (the market's, less price noise), one per player.
 *
 * Two preferences come first: lines at the standard payout, because the EV is worked out
 * on that table, and one pick per game, so legs don't move together. On many nights those
 * can't fill an entry (on Dec 15 2026, 71 lines were ready but only 3 paid the standard
 * rate, in 2 games), and stopping at 2 picks is no use to someone who asked for 5. So the
 * spots still open take odds-adjusted lines from other games, then a second pick from a
 * game already used, and each of those picks says what it went against.
 *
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
  /** PrizePicks marks the line odds-adjusted: it doesn't pay the standard table. Null when not known. */
  adjusted?: boolean | null;
}

/** A preference a pick went against, because nothing that kept to it was left for its spot. */
export type Bent = "adjusted" | "same_game";

export interface BuiltLeg<T extends EntryLegInput> {
  c: T;
  /** Clears the entry's per-leg break-even by at least the edge threshold. */
  clears: boolean;
  bent: Bent[];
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
  /** One pick per game, for as long as there are games. */
  oneGamePerLeg: boolean;
  /** Lines at the standard payout, for as long as there are any. */
  standardFirst?: boolean;
  /** Leave spots open rather than go against either preference. */
  strict?: boolean;
}

/** What "Build best N" did, for each view to say in its own words. */
export type BuildReport =
  /** The payout table has no entry of that size. */
  | { kind: "no_entry"; asked: number }
  /** Fewer than two lines can be used right now. */
  | { kind: "nothing"; asked: number; found: number; league: string | null; noLines: boolean }
  | {
      kind: "built";
      asked: number;
      league: string | null;
      legs: BuiltLeg<ScoredPick>[];
      /** Who it would have taken but for the injury report. */
      leftOut: string | null;
      /** Which preferences it went against to fill every spot. */
      bent: string | null;
      /** The entry type these picks do best in, and how many of them clear what it asks. */
      fits: PayoutEntry;
      clearing: number;
      adjusted: boolean;
    };

/** A pick already in the entry, as far as choosing the others goes. */
export type KeptLeg = Pick<EntryLegInput, "player" | "gameKey" | "team">;

/** Every leg on one known team. */
export function oneTeam(legs: { team?: string | null }[]): boolean {
  const first = legs[0]?.team?.toUpperCase();
  return legs.length >= 2 && Boolean(first) && legs.every((l) => l.team?.toUpperCase() === first);
}

/** What each pass over the lines may go against: nothing, then the payout, then the game, then both. */
const PASSES: Bent[][] = [[], ["adjusted"], ["same_game"], ["adjusted", "same_game"]];

/**
 * Picks for `limit` spots, one per player and from at least two teams. Each pass takes the most
 * likely lines first; a later one runs only while spots are open. Standard lines from new games
 * go first, and games stay apart before payouts do: the app shows what an odds-adjusted entry
 * pays, but not how two picks in one game move together. `kept`: picks already in the entry,
 * which count toward `limit` and take up their player and game.
 */
export function fillLegs<T extends EntryLegInput>(
  cands: T[],
  opts: Omit<BuildOptions, "minEdge">,
  limit = Infinity,
  kept: KeptLeg[] = [],
): { c: T; bent: Bent[] }[] {
  const pool = [...cands].sort((a, b) => countedOf(b) - countedOf(a));
  const out: { c: T; bent: Bent[] }[] = [];
  const players = new Set(kept.map((k) => normName(k.player)));
  const games = new Set(kept.map((k) => k.gameKey));
  for (const allowed of opts.strict ? PASSES.slice(0, 1) : PASSES) {
    for (const c of pool) {
      if (kept.length + out.length >= limit) return out;
      const player = normName(c.player);
      if (players.has(player)) continue;
      const bent: Bent[] = [];
      if (opts.standardFirst && c.adjusted === true) bent.push("adjusted");
      if (opts.oneGamePerLeg && games.has(c.gameKey)) bent.push("same_game");
      if (!bent.every((b) => allowed.includes(b))) continue;
      if (kept.length + out.length === limit - 1 && oneTeam([...kept, ...out.map((x) => x.c), c])) continue;
      out.push({ c, bent });
      players.add(player);
      games.add(c.gameKey);
    }
  }
  return out;
}

/** The pick for the one spot open in an entry, by the same rules. Null when no line fits. */
export function nextBest<T extends EntryLegInput>(cands: T[], kept: KeptLeg[], opts: Omit<BuildOptions, "minEdge">): { c: T; bent: Bent[] } | null {
  return fillLegs(cands, opts, kept.length + 1, kept)[0] ?? null;
}

export function buildEntry<T extends EntryLegInput>(cands: T[], entry: PayoutEntry, opts: BuildOptions): BuiltEntry<T> {
  const legs = fillLegs(cands, opts, entry.picks).map((x) => ({ ...x, clears: countedOf(x.c) - entry.breakEven >= opts.minEdge }));
  return {
    entry,
    legs,
    result: legs.length === entry.picks ? evaluateEntry(legs.map((l) => countedOf(l.c)), entry) : null,
    clearing: legs.filter((l) => l.clears).length,
  };
}

const bentBy = (legs: { bent: Bent[] }[], why: Bent) => legs.filter((l) => l.bent.includes(why)).length;

/** True when an entry was filled with odds-adjusted lines, so its EV at the standard payout runs high. */
export const tookAdjusted = (b: { legs: { bent: Bent[] }[] }) => bentBy(b.legs, "adjusted") > 0;

/** Highest EV first, after putting entries that needed odds-adjusted lines last: their EV isn't what the app pays. */
export function byValue(a: BuiltEntry<EntryLegInput>, b: BuiltEntry<EntryLegInput>): number {
  return Number(tookAdjusted(a)) - Number(tookAdjusted(b)) || (b.result?.ev ?? -Infinity) - (a.result?.ev ?? -Infinity);
}

/** The best entry of every type and size the lines can fill, best first (see byValue). */
export function bestEntries<T extends EntryLegInput>(cands: T[], table: PayoutTable, opts: BuildOptions): BuiltEntry<T>[] {
  return table.entries
    .map((e) => buildEntry(cands, e, opts))
    .filter((b) => b.result)
    .sort(byValue);
}

/** Why some picks went against a preference, in a sentence. Null when none did. */
export function bentNote(legs: { bent: Bent[] }[], opts: Pick<BuildOptions, "oneGamePerLeg" | "standardFirst">): string | null {
  const adjusted = bentBy(legs, "adjusted");
  const shared = bentBy(legs, "same_game");
  if (!adjusted && !shared) return null;
  const kept = legs.filter((l) => l.bent.length === 0).length;
  const what = opts.standardFirst ? " at the standard payout" : "";
  const where = opts.oneGamePerLeg ? " in different games" : "";
  const had = kept === 0 ? `No lines${what} were left${where}` : `Only ${kept} line${kept === 1 ? "" : "s"}${what} ${kept === 1 ? "was" : "were"} left${where}`;
  const took = [
    adjusted ? `${adjusted} ${adjusted === 1 ? "is" : "are"} odds-adjusted` : null,
    shared ? `${shared} share${shared === 1 ? "s" : ""} a game with another pick` : null,
  ].filter(Boolean);
  return `${had}, so ${took.join(" and ")}.`;
}
