import "server-only";
import { isFirstQuarter } from "@/lib/first-quarter";
import { GAME_OVER_AFTER, gameOf, gradeFromLogs, readyToGrade, type GradeOutcome, type GradeRequest } from "@/lib/grade";
import { normName } from "@/lib/pick";
import { researchLeague, type GameLogEntry, type PlayerLogs } from "@/lib/research";
import { firstQuarterOf, playerLogs } from "@/lib/server/espn";
import { gradeTennis, TENNIS, tennisMatches, type TennisMatch } from "@/lib/tennis";

/**
 * Grades Pick of the Day records from ESPN box scores (free, keyless). A
 * player's log is refetched when the saved copy predates the end of the game,
 * at most every 15 minutes, so checking often costs little.
 */

const CONCURRENCY = 4;

export type LogsOrError = GameLogEntry[] | { error: string; retry: boolean };

/** How logsFor keys its answers. */
export const logsKey = (r: Pick<GradeRequest, "league" | "player" | "team">) => `${researchLeague(r.league)}|${normName(r.player)}|${r.team ?? ""}`;

/** The player's logs, with the first quarter of the games these records are about. */
async function withQuarters({ espnId, logs }: PlayerLogs, reqs: GradeRequest[]): Promise<GameLogEntry[]> {
  const games = new Set(reqs.map((r) => gameOf(r, logs)).filter((g) => g?.gameId && g.final !== false));
  const read = new Map(await Promise.all([...games].map(async (g) => [g, await firstQuarterOf(g!.gameId!).catch(() => null)] as const)));
  return logs.map((g) => {
    const points = read.get(g);
    return points ? { ...g, firstQuarter: points[espnId] ?? null } : g;
  });
}

/** Game logs for every player whose game should be over: one ESPN lookup per player, however many records are waiting. */
export async function logsFor(reqs: GradeRequest[], now = Date.now()): Promise<Map<string, LogsOrError>> {
  const lookups = new Map<string, { league: string; player: string; team: string | null; notBefore: number; quarters: GradeRequest[] }>();
  for (const r of reqs) {
    const rl = researchLeague(r.league);
    if (!rl || !readyToGrade(r, now)) continue;
    const key = logsKey(r);
    const notBefore = Date.parse(r.startsAt!) + GAME_OVER_AFTER[rl];
    const prev = lookups.get(key);
    const quarters = [...(prev?.quarters ?? []), ...(isFirstQuarter(r.stat) ? [r] : [])];
    lookups.set(key, { league: rl, player: r.player, team: r.team, notBefore: Math.max(prev?.notBefore ?? 0, notBefore), quarters });
  }

  const logs = new Map<string, LogsOrError>();
  const queue = [...lookups.entries()];
  async function worker() {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [key, p] = next;
      const rl = researchLeague(p.league)!;
      try {
        const got = await playerLogs(rl, p.player, p.team, Math.min(p.notBefore, now));
        logs.set(key, "error" in got ? { error: `${p.player} isn't on ESPN under that name; grade it by hand.`, retry: false } : p.quarters.length ? await withQuarters(got, p.quarters) : got.logs);
      } catch {
        logs.set(key, { error: "Couldn't reach ESPN; will try again.", retry: true });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
  return logs;
}

/** Grades one record from what logsFor found. */
export function gradeWith(r: GradeRequest, got: LogsOrError | undefined, now: number): GradeOutcome {
  if (got && !Array.isArray(got)) return { id: r.id, result: null, actual: null, note: got.error, retry: got.retry };
  return gradeFromLogs(r, got ?? [], now);
}

const isTennis = (r: Pick<GradeRequest, "league">) => r.league.toUpperCase() === TENNIS;

const scoreboards = new Map<string, { at: number; matches: Promise<TennisMatch[]> }>();
const SCORES_FOR_MS = 10 * 60_000;

/** One tour's singles matches around a day, from ESPN's scoreboard (free): an answer covers the whole tournament. */
function tennisDay(tour: "atp" | "wta", day: string, now: number): Promise<TennisMatch[]> {
  const key = `${tour}|${day}`;
  const had = scoreboards.get(key);
  if (had && now - had.at < SCORES_FOR_MS) return had.matches;
  const matches = fetch(`https://site.api.espn.com/apis/site/v2/sports/tennis/${tour}/scoreboard?dates=${day}`, { cache: "no-store", signal: AbortSignal.timeout(20_000) })
    .then(async (r) => (r.ok ? tennisMatches(await r.json()) : []))
    .catch(() => []);
  if (scoreboards.size > 20) scoreboards.clear();
  scoreboards.set(key, { at: now, matches });
  return matches;
}

/** Grades tennis picks from ESPN's set scores. */
async function gradeMatches(reqs: GradeRequest[], now: number): Promise<Map<string, GradeOutcome>> {
  const days = new Set(reqs.filter((r) => readyToGrade(r, now)).map((r) => new Date(r.startsAt!).toISOString().slice(0, 10).replaceAll("-", "")));
  const matches = (await Promise.all([...days].flatMap((d) => (["atp", "wta"] as const).map((tour) => tennisDay(tour, d, now))))).flat();
  return new Map(reqs.map((r) => [r.id, readyToGrade(r, now) ? gradeTennis(r, matches, now) : { id: r.id, result: null, actual: null, note: "The match isn't over yet.", retry: true }]));
}

export async function gradePicks(reqs: GradeRequest[], now = Date.now()): Promise<GradeOutcome[]> {
  const [logs, tennis] = await Promise.all([logsFor(reqs.filter((r) => !isTennis(r)), now), gradeMatches(reqs.filter(isTennis), now)]);
  return reqs.map((r) => tennis.get(r.id) ?? gradeWith(r, logs.get(logsKey(r)), now));
}
