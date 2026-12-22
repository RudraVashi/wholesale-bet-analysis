import "server-only";
import { availabilityFinder, withAvailability } from "@/lib/availability";
import { gatherLines } from "@/lib/gather";
import { barsFrom, judgeAll } from "@/lib/plain";
import { newReadings, withWorths } from "@/lib/readings";
import { getCheatSheets } from "@/lib/server/cheat-sheet";
import { getAvailability } from "@/lib/server/context";
import { noteReadings, readReadings, readWorths, saveWorths } from "@/lib/server/readings";
import { getPayouts } from "@/lib/server/reference";
import { savedBoard, savedLeagues, withBooks } from "@/lib/server/saved-board";
import { syncedSettings } from "@/lib/server/sync-store";

/**
 * Every line the desk has saved, judged as the pages judge it. What each is worth is kept with its
 * number (see lib/readings), so call this right after reading lines, while the two belong together.
 * Spends nothing.
 */
export async function judgeSaved(now: number) {
  const [cheat, leagues, settings, payouts, health, readings] = await Promise.all([
    getCheatSheets(),
    savedLeagues(),
    syncedSettings(),
    getPayouts(),
    getAvailability(false),
    readReadings(now),
  ]);
  const boards = await Promise.all(leagues.map(async (l) => withBooks(await savedBoard(l.league))));
  const gathered = gatherLines({ sheets: cheat.sheets, boards, settings, payouts, now });
  const rows = boards.flatMap((b) => [b, ...(b.slots ?? []), ...(b.pages ?? [])].flatMap((x) => x.rows));
  const worths = withWorths(await readWorths(), gathered.candidates, now);
  await saveWorths(worths);
  await noteReadings(newReadings(rows, gathered.candidates, readings, worths, now), now);

  const candidates = withAvailability(gathered.candidates, availabilityFinder(health.reports));
  const { minEdge, minEv } = settings;
  return {
    candidates,
    opts: { payouts, minEdge, minEv },
    judged: judgeAll(candidates, barsFrom(payouts, minEdge, minEv), now),
  };
}
export type Judgement = Awaited<ReturnType<typeof judgeSaved>>;
