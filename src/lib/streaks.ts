/**
 * Streak study: when a player has gone over (or under) a line several games
 * running, how often does the next game go the same way, and how does that
 * compare with how often that player goes that way at all?
 *
 * Each player's past games are measured against today's line for the same
 * stat. Books move lines after a streak, so this measures form, not whether a
 * streak beat the line that was posted at the time.
 */

export type StreakSide = "over" | "under";

/** Over = 1, under = 0, oldest game first. Games exactly on the line are dropped. */
export function outcomes(valuesOldestFirst: number[], line: number): (0 | 1)[] {
  return valuesOldestFirst.filter((v) => v !== line).map((v) => (v > line ? 1 : 0));
}

/** Times a run of at least k `side` games was followed by another game, and how many of those went the same way. */
export function afterRuns(seq: (0 | 1)[], k: number, side: StreakSide): { events: number; same: number } {
  const want = side === "over" ? 1 : 0;
  let events = 0;
  let same = 0;
  let run = 0;
  for (const x of seq) {
    if (run >= k) {
      events += 1;
      if (x === want) same += 1;
    }
    run = x === want ? run + 1 : 0;
  }
  return { events, same };
}

/** The run going into the next game, newest game first. Pushes end it. */
export function currentRun(valuesNewestFirst: number[], line: number): { side: StreakSide; length: number } | null {
  let side: StreakSide | null = null;
  let length = 0;
  for (const v of valuesNewestFirst) {
    if (v === line) break;
    const s: StreakSide = v > line ? "over" : "under";
    if (side == null) side = s;
    if (s !== side) break;
    length += 1;
  }
  return side ? { side, length } : null;
}

export interface StreakCell {
  /** Run length: k or more straight games. */
  k: number;
  side: StreakSide;
  /** Times a run like this was followed by a game. */
  events: number;
  /** Share of those next games that went the same way. */
  continued: number | null;
  /** How often the same players went that way in all their games, weighted like the events. */
  usual: number | null;
}

export interface StreakGroup {
  league: string;
  lines: number;
  games: number;
  cells: StreakCell[];
}

export const STREAK_LENGTHS = [3, 4, 5, 6] as const;

/** Lines with fewer decided games than this are left out: too short to say anything. */
export const MIN_GAMES = 20;

export function studyGroup(league: string, seqs: (0 | 1)[][], lengths: readonly number[] = STREAK_LENGTHS): StreakGroup {
  const usable = seqs.filter((s) => s.length >= MIN_GAMES);
  const cells: StreakCell[] = [];
  for (const side of ["over", "under"] as const) {
    for (const k of lengths) {
      let events = 0;
      let same = 0;
      let usualSum = 0;
      for (const seq of usable) {
        const r = afterRuns(seq, k, side);
        if (!r.events) continue;
        const overs = seq.reduce<number>((a, x) => a + x, 0);
        const rate = side === "over" ? overs / seq.length : 1 - overs / seq.length;
        events += r.events;
        same += r.same;
        usualSum += r.events * rate;
      }
      cells.push({ k, side, events, continued: events ? same / events : null, usual: events ? usualSum / events : null });
    }
  }
  return { league, lines: usable.length, games: usable.reduce((a, s) => a + s.length, 0), cells };
}

export interface StreakStudy {
  observedAt: string;
  /** "ALL" first, then each league with data. */
  groups: StreakGroup[];
  /** Players whose logs couldn't be read. */
  missingPlayers: number;
  note: string;
}

export const STREAK_NOTE =
  "Each player's last two seasons, measured against today's line for the same stat. Books move lines after streaks, so this measures form, not whether a streak beat the line posted at the time.";

export function findCell(study: StreakStudy | null, league: string, side: StreakSide, k: number): { group: StreakGroup; cell: StreakCell } | null {
  if (!study) return null;
  const group = study.groups.find((g) => g.league === league) ?? null;
  if (!group) return null;
  // Use the longest studied run the player has reached.
  const usableK = Math.min(k, Math.max(...group.cells.map((c) => c.k)));
  const cell = group.cells.find((c) => c.side === side && c.k === usableK) ?? null;
  return cell && cell.events > 0 ? { group, cell } : null;
}
