import "server-only";
import { GAME_OVER_AFTER, gradeFromLogs, readyToGrade, type GradeOutcome, type GradeRequest } from "@/lib/grade";
import { normName } from "@/lib/pick";
import { researchLeague, type GameLogEntry } from "@/lib/research";
import { playerLogs } from "@/lib/server/espn";

/**
 * Grades Pick of the Day records from ESPN box scores (free, keyless). A
 * player's log is refetched when the saved copy predates the end of the game,
 * at most every 15 minutes, so checking often costs little.
 */

const CONCURRENCY = 4;

export async function gradePicks(reqs: GradeRequest[], now = Date.now()): Promise<GradeOutcome[]> {
  // One ESPN lookup per player, however many of their records are waiting.
  const lookups = new Map<string, { league: string; player: string; team: string | null; notBefore: number }>();
  for (const r of reqs) {
    const rl = researchLeague(r.league);
    if (!rl || !readyToGrade(r, now)) continue;
    const key = `${rl}|${normName(r.player)}`;
    const notBefore = Date.parse(r.startsAt!) + GAME_OVER_AFTER[rl];
    const prev = lookups.get(key);
    lookups.set(key, { league: rl, player: r.player, team: r.team, notBefore: Math.max(prev?.notBefore ?? 0, notBefore) });
  }

  const logs = new Map<string, GameLogEntry[] | { error: string; retry: boolean }>();
  const queue = [...lookups.entries()];
  async function worker() {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [key, p] = next;
      const rl = researchLeague(p.league)!;
      try {
        const got = await playerLogs(rl, p.player, p.team, Math.min(p.notBefore, now));
        logs.set(key, "error" in got ? { error: `${p.player} isn't on ESPN under that name; grade it by hand.`, retry: false } : got.logs);
      } catch {
        logs.set(key, { error: "Couldn't reach ESPN; will try again.", retry: true });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));

  return reqs.map((r) => {
    const rl = researchLeague(r.league);
    const got = rl ? logs.get(`${rl}|${normName(r.player)}`) : undefined;
    if (got && !Array.isArray(got)) return { id: r.id, result: null, actual: null, note: got.error, retry: got.retry };
    return gradeFromLogs(r, got ?? [], now);
  });
}
