/**
 * Grades Pick of the Day records from box scores, so the track record fills
 * itself in. Pure: the game logs come from ESPN (lib/server/espn.ts).
 *
 * A pick is graded only once its game is final. A player with no box score a
 * day and a half after the start is graded void (didn't play), the way
 * PrizePicks removes a leg for a player who doesn't play.
 */
import { isFirstQuarter } from "@/lib/first-quarter";
import type { PickResult } from "@/lib/pick";
import { canonTeam, researchLeague, statValue, type GameLogEntry, type ResearchLeague } from "@/lib/research";
import { TENNIS, TENNIS_OVER_MS } from "@/lib/tennis";
import type { Side } from "@/lib/types";

const HOUR = 3600_000;

/** After this long past the start, a game is treated as over and its box score as complete. */
export const GAME_OVER_AFTER: Record<ResearchLeague, number> = { NBA: 3 * HOUR, NHL: 3.5 * HOUR, NFL: 4 * HOUR };
/** With no box score this long after the start, the player didn't play. */
export const VOID_AFTER = 30 * HOUR;
/** A box score without a final result is trusted anyway this long after the start. */
const FINAL_GRACE = 8 * HOUR;
/** A log entry within this long of the start time is the same game. */
const SAME_GAME = 12 * HOUR;

export interface GradeRequest {
  id: string;
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  stat: string;
  line: number;
  side: Side;
  startsAt: string | null;
}

export interface GradeOutcome {
  id: string;
  /** Null when it can't be graded yet (or can't be graded automatically). */
  result: Exclude<PickResult, "open"> | null;
  /** The player's number for that stat, when there was a box score. */
  actual: number | null;
  /** Plain words: what happened, or why it isn't graded yet. */
  note: string;
  /** False when waiting can't help: grade it by hand. */
  retry: boolean;
}

/** Whether the desk can look up how a league's picks did. */
export const canGrade = (league: string): boolean => researchLeague(league) != null || league.toUpperCase() === TENNIS;

/** When a record is worth sending to be graded: its game should be over. */
export function readyToGrade(r: Pick<GradeRequest, "league" | "startsAt">, now: number): boolean {
  const rl = researchLeague(r.league);
  const t = Date.parse(r.startsAt ?? "");
  if (r.league.toUpperCase() === TENNIS) return Number.isFinite(t) && now >= t + TENNIS_OVER_MS;
  return rl != null && Number.isFinite(t) && now >= t + GAME_OVER_AFTER[rl];
}

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1).replace(/\.0$/, ""));

/** The game a record is about among the player's: the one against that opponent around its start, or the only one then. */
export function gameOf({ league, opponent, startsAt }: Pick<GradeRequest, "league" | "opponent" | "startsAt">, logs: GameLogEntry[]): GameLogEntry | undefined {
  const rl = researchLeague(league);
  const start = Date.parse(startsAt ?? "");
  const opp = rl && opponent ? canonTeam(rl, opponent) : null;
  const near = logs.filter((e) => Math.abs(Date.parse(e.date) - start) < SAME_GAME);
  return near.find((e) => opp != null && e.opp === opp) ?? (opp == null || near.length === 1 ? near[0] : undefined);
}

/** Grades one record from the player's game logs (newest first or any order). */
export function gradeFromLogs(req: GradeRequest, logs: GameLogEntry[], now: number): GradeOutcome {
  const base = { id: req.id, actual: null };
  const rl = researchLeague(req.league);
  if (!rl) return { ...base, result: null, note: `Auto-grading covers NBA, NFL, NHL and tennis; grade ${req.league} by hand.`, retry: false };
  const start = Date.parse(req.startsAt ?? "");
  if (!Number.isFinite(start)) return { ...base, result: null, note: "No start time saved; grade it by hand.", retry: false };
  if (now < start + GAME_OVER_AFTER[rl]) return { ...base, result: null, note: "Game not over yet.", retry: true };

  const game = gameOf(req, logs);
  if (!game) {
    if (now >= start + VOID_AFTER) {
      return { ...base, result: "void", note: "No box score for this game: the player didn't play.", retry: false };
    }
    return { ...base, result: null, note: "Box score not posted yet.", retry: true };
  }
  // ESPN marks finished games with a result; a long game (overtime, delays) waits for it.
  if (game.final === false && now < start + FINAL_GRACE) {
    return { ...base, result: null, note: "Game still going.", retry: true };
  }
  if (Object.keys(game.stats).length === 0) {
    return { ...base, result: "void", note: "Listed for the game but didn't play.", retry: false };
  }
  const quarter = isFirstQuarter(req.stat);
  // PrizePicks takes out a player who doesn't play at all. For one who only misses the quarter its rules don't say.
  if (quarter && game.firstQuarter === null) {
    return { ...base, result: null, note: "Played, but not in the first quarter. Grade it by hand, the way PrizePicks counted it.", retry: false };
  }
  const actual = quarter ? (game.firstQuarter ?? null) : statValue(rl, req.stat, game);
  if (actual == null) {
    if (quarter && now < start + VOID_AFTER) return { ...base, result: null, note: "ESPN's play-by-play isn't up yet.", retry: true };
    return { ...base, result: null, note: `ESPN's ${quarter ? "play-by-play" : "box score"} doesn't have ${req.stat}; grade it by hand.`, retry: false };
  }
  const result: GradeOutcome["result"] =
    actual === req.line ? "push" : (actual > req.line) === (req.side === "over") ? "hit" : "miss";
  const word = result === "push" ? "exactly the line" : actual > req.line ? "over" : "under";
  return { ...base, actual, result, note: `${fmt(actual)} ${quarter ? "points in the first quarter" : req.stat}: ${word} ${fmt(req.line)}.`, retry: false };
}
