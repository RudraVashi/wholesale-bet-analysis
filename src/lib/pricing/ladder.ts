/**
 * Ladders: one player, stat and game at several numbers, the standard line with goblins below it
 * and demons above. The chance of More has to fall as the number rises. When two prices say
 * otherwise, or sit nearly level where the stat says they belong well apart, one of them is wrong,
 * and the desk goes by the better-backed one. Pure and client-safe.
 */
import { normName } from "@/lib/names";
import { moveChance, type Spread } from "@/lib/pricing/move";
import { logit } from "@/lib/pricing/odds";
import { isFullGame } from "@/lib/pricing/price-row";

/** A price at one number of a ladder. */
export interface Rung {
  line: number;
  /** The chance of More the desk counts there. */
  over: number;
  books: string[];
  /** Who set it: sportsbooks, or only the free cheat sheet. */
  basis: "books" | "sheet";
  /** Set on PrizePicks' standard line. */
  standard?: boolean;
}

/**
 * How far a price is believed next to the others on its ladder: the standard line's first
 * (PrizePicks sets it near even, and the books agree to within a couple of points), then
 * sportsbooks' over the cheat sheet's alone, then more books, then the one nearer even.
 */
const trust = (r: Rung) => (r.standard ? 200 : 0) + (r.basis === "books" ? 100 : 0) + r.books.length + 0.5 - Math.abs(r.over - 0.5);

/**
 * Two prices on a ladder stand together when they're at least this share of the expected gap apart
 * (in log-odds). Of 60 pairs with a cheat-sheet price in them, read together between Dec 14 and 16
 * 2026, two fell short: both a demon only one exchange priced.
 */
const MIN_SHARE = 0.5;
/** A gap this size (50 against 73 in 100) is enough at any distance: far out, the curve itself is the weaker evidence. */
const PLENTY = 1;

/** Whether `other` can be right, given a price the desk believes more. */
function standsWith(sure: Rung, other: Rung, spread: Spread | null): boolean {
  if (sure.line === other.line) return true;
  const gap = (logit(sure.over) - logit(other.over)) * Math.sign(other.line - sure.line);
  if (!(gap > 0)) return false;
  if (!spread) return true;
  const expected = Math.abs(logit(sure.over) - logit(moveChance(sure.line, sure.over, other.line, spread)));
  return gap >= Math.min(PLENTY, MIN_SHARE * expected);
}

/** One ladder's prices, best-backed first, split into those that stand together and those that can't be right next to them. */
export function settle<T extends Rung>(rungs: T[], spread: Spread | null): { stand: T[]; crossed: T[] } {
  const stand: T[] = [];
  const crossed: T[] = [];
  for (const r of [...rungs].sort((a, b) => trust(b) - trust(a))) {
    (stand.every((s) => standsWith(s, r, spread)) ? stand : crossed).push(r);
  }
  return { stand, crossed };
}

/** What places a line on a ladder. */
export interface LadderLine {
  league: string;
  player: string;
  stat: string;
  startsAt: string | null;
  /** The part of the game it covers: all of it when missing. */
  period?: string;
}

/** Starts this close are one game: PrizePicks lists some of a game's lines a few minutes after the rest. */
const SAME_GAME_MS = 4 * 3600_000;

/** Whether two start times can be one game's. One that isn't known could be any. */
export function sameGame(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = Date.parse(a ?? "");
  const y = Date.parse(b ?? "");
  return !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x - y) <= SAME_GAME_MS;
}

/** Lines gathered into ladders. A half's numbers are never set against a full game's. */
export function ladders<T>(lines: T[], at: (l: T) => LadderLine): T[][] {
  const byStat = new Map<string, T[][]>();
  for (const l of lines) {
    const { league, player, stat, startsAt, period = "game" } = at(l);
    const k = `${league.toUpperCase()}|${normName(player)}|${normName(stat)}|${isFullGame(period) ? "" : normName(period)}`;
    const games = byStat.get(k) ?? [];
    const game = games.find((g) => g.every((x) => sameGame(at(x).startsAt, startsAt)));
    if (game) game.push(l);
    else games.push([l]);
    byStat.set(k, games);
  }
  return [...byStat.values()].flat();
}

/** The lines whose price can't be right next to a better-backed one at another of the player's numbers. */
export function crossedLines<T>(
  lines: T[],
  read: {
    at: (l: T) => LadderLine;
    /** Null for a line with no price. */
    rung: (l: T) => Rung | null;
    spread: (l: T) => Spread | null;
  },
): Set<T> {
  const out = new Set<T>();
  for (const ladder of ladders(lines, read.at)) {
    if (ladder.length < 2) continue;
    const priced = ladder.flatMap((l) => {
      const rung = read.rung(l);
      return rung ? [{ ...rung, l }] : [];
    });
    for (const x of settle(priced, read.spread(ladder[0]!)).crossed) out.add(x.l);
  }
  return out;
}
