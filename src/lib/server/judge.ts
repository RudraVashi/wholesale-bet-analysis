import "server-only";
import { playable } from "@/lib/apps";
import { availabilityFinder, withAvailability } from "@/lib/availability";
import { foundDiscounts } from "@/lib/discount";
import { gatherLines } from "@/lib/gather";
import { barsFrom, judgeAll } from "@/lib/plain";
import { newReadings, withWorths } from "@/lib/readings";
import { repricePlan } from "@/lib/reread";
import { getCheatSheets } from "@/lib/server/cheat-sheet";
import { getAvailability } from "@/lib/server/context";
import { againDue, rereadGames } from "@/lib/server/extra-books";
import { noteReadings, readReadings, readWorths, saveWorths } from "@/lib/server/readings";
import { getPayouts } from "@/lib/server/reference";
import { savedBoard, savedLeagues, withBooks } from "@/lib/server/saved-board";
import { saveShown, syncedPicks } from "@/lib/server/shown";
import { syncedApps, syncedSettings } from "@/lib/server/sync-store";
import { withSides } from "@/lib/shown";
import type { CheatSheetPayload } from "@/lib/types";

/** Every line the desk has saved, judged as the pages judge it, and which sides that puts in front of you noted. Spends nothing. */
async function judgeLines(now: number, cheat?: CheatSheetPayload) {
  const [{ sheets, discounts, apps, shown }, leagues, settings, payouts, health, yours, used] = await Promise.all([
    cheat ?? getCheatSheets(),
    savedLeagues(),
    syncedSettings(),
    getPayouts(),
    getAvailability(false),
    syncedPicks(),
    syncedApps(),
  ]);
  const boards = await Promise.all(leagues.map(async (l) => withBooks(await savedBoard(l.league))));
  const all = gatherLines({ sheets, boards, settings, payouts, now }).candidates;
  const know = availabilityFinder(health.reports);
  const candidates = withAvailability(withSides(all, shown, yours), know);
  const { minEdge, minEv } = settings;
  const bars = barsFrom(payouts, minEdge, minEv);
  const judged = judgeAll(candidates, bars, now);
  await saveShown(judged, now);
  return {
    boards,
    candidates,
    opts: { payouts, minEdge, minEv },
    judged,
    discounts: foundDiscounts(discounts?.list ?? [], judged, { bars, payouts, minEv, now }),
    /** What can be played on the other apps they use. */
    apps: playable(apps?.picks ?? [], know, now).filter((p) => used.includes(p.app)),
  };
}

/**
 * Judges every saved line, and keeps what each is worth with its number (see lib/readings), so call this
 * right after reading lines, while the two belong together. Spends nothing.
 */
export async function judgeSaved(now: number) {
  const { boards, ...judgement } = await judgeLines(now);
  const rows = boards.flatMap((b) => [b, ...(b.slots ?? []), ...(b.pages ?? [])].flatMap((x) => x.rows));
  const worths = withWorths(await readWorths(), judgement.candidates, now);
  await saveWorths(worths);
  await noteReadings(newReadings(rows, judgement.candidates, await readReadings(now), worths, now), now);
  return judgement;
}
export type Judgement = Awaited<ReturnType<typeof judgeSaved>>;

/** The same, once the sportsbooks have been asked again about the games whose picks hang on prices too old for them (see repricePlan in lib/reread). */
export async function judgeFresh(): Promise<Judgement> {
  const now = Date.now();
  const found = await judgeSaved(now);
  return (await rereadGames(repricePlan(found.judged, now))) ? judgeSaved(Date.now()) : found;
}

/** Whether a page about to show these lines should get newer prices for some of them. Reads nothing new. */
export async function pricesDue(cheat: CheatSheetPayload): Promise<boolean> {
  const now = Date.now();
  return againDue(repricePlan((await judgeLines(now, cheat)).judged, now), now);
}
