/**
 * A player's last games in one stat, counted from box scores (see lib/server/espn). Pure.
 *
 * The free cheat sheet comes with counts of its own, but they only cover games PrizePicks graded for
 * that stat: checked against the games really played on Dec 16, 2026, 86 of 191 were off, some by five
 * games in eight. So the desk doesn't use them. It counts the games itself, and the pages show the
 * numbers next to the count so it can be checked by eye.
 */
import { gameDaysBetween } from "@/lib/format";
import { normName } from "@/lib/names";
import { canonStatKey, gamesBefore, MINUTES_KEY, researchLeague, statValue, supportedStat, type GameLogEntry, type ResearchLeague } from "@/lib/research";

/** How many games back the pages count. */
export const LAST_GAMES = 10;

export interface Recent {
  /** The stat in each of the last games played, newest first. */
  values: number[];
  /** When the newest of them was. */
  latest: string;
  /** A long break those games straddle, or that tonight's game would end: what came before it says less about tonight. */
  gap: Gap | null;
}

export interface Gap {
  /** Days between the two games around it. */
  days: number;
  /** Games played since. None means tonight's is the first one back. */
  since: number;
  /** Time played a game since, and in the games before; null where box scores don't have it. */
  minutes: number | null;
  before: number | null;
}

/** Days off that mean games missed, not just the schedule: past the NBA's and NHL's All-Star break, or an NFL bye. */
const BREAK_DAYS: Record<ResearchLeague, number> = { NBA: 12, NHL: 12, NFL: 18 };
/** After this many games back, the break is old news. */
const BACK_GAMES = 4;

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** One player's last games in a stat before the game at `startsAt`. Null when the logs don't have the stat, or any games. */
export function recentOf(league: ResearchLeague, stat: string, logs: GameLogEntry[], startsAt: string | null): Recent | null {
  const games = gamesBefore(logs, startsAt)
    .map((g) => ({ g, v: statValue(league, stat, g) }))
    .filter((x): x is { g: GameLogEntry; v: number } => x.v != null)
    .sort((a, b) => Date.parse(b.g.date) - Date.parse(a.g.date));
  if (games.length === 0) return null;
  return {
    values: games.slice(0, LAST_GAMES).map((x) => x.v),
    latest: games[0]!.g.date,
    gap: gapIn(
      league,
      games.map((x) => x.g),
      startsAt,
    ),
  };
}

function gapIn(league: ResearchLeague, games: GameLogEntry[], startsAt: string | null): Gap | null {
  const key = MINUTES_KEY[league];
  const minutes = (xs: GameLogEntry[]) => (key ? mean(xs.map((g) => g.stats[key]).filter((m): m is number => Number.isFinite(m))) : null);
  for (let since = 0; since <= BACK_GAMES && since < games.length; since++) {
    const next = since === 0 ? startsAt : games[since - 1]!.date;
    const last = games[since]!;
    if (!next || !Number.isFinite(Date.parse(next))) continue;
    // Everyone is off over the summer.
    if (overSummer(last.date, next)) return null;
    const days = gameDaysBetween(last.date, next);
    if (days >= BREAK_DAYS[league]) {
      const before = games.slice(since, since + LAST_GAMES).filter((g) => g.season === last.season);
      return { days, since, minutes: since ? minutes(games.slice(0, since)) : null, before: minutes(before) };
    }
  }
  return null;
}

/** None of these leagues plays on August 1. */
function overSummer(from: string, to: string): boolean {
  const a = new Date(from);
  const next = Date.UTC(a.getUTCFullYear(), 7, 1);
  const summer = next > a.getTime() ? next : Date.UTC(a.getUTCFullYear() + 1, 7, 1);
  return Date.parse(to) > summer;
}

/** How many of the games went over a number, under it, or landed right on it. */
export function recordAt(values: number[], line: number): { games: number; over: number; under: number; ties: number } {
  const over = values.filter((v) => v > line).length;
  const ties = values.filter((v) => v === line).length;
  return { games: values.length, over, under: values.length - over - ties, ties };
}

// ---------------------------------------------------------------------------
// Asking for them

/** One player and stat, and when the next game starts. */
export interface RecentAsk {
  league: string;
  player: string;
  team: string | null;
  stat: string;
  startsAt: string | null;
}

/** The same player and stat under any spelling. */
export const recentKey = (a: Pick<RecentAsk, "league" | "player" | "stat">): string => `${a.league.toUpperCase()}|${normName(a.player)}|${canonStatKey(a.stat)}`;

/** Whether box scores have this stat at all (NBA, NFL and NHL, most stats). */
export function hasRecent(a: Pick<RecentAsk, "league" | "stat">): boolean {
  const rl = researchLeague(a.league);
  return rl != null && supportedStat(rl, a.stat);
}
