import "server-only";
import { playable } from "@/lib/apps";
import { foundDiscounts } from "@/lib/discount";
import { gatherLines } from "@/lib/gather";
import { judgedLines } from "@/lib/moment";
import type { PickCandidate } from "@/lib/pick";
import { barsFrom, byVerdict, isGood, tonightCall } from "@/lib/plain";
import { newReadings, withWorths } from "@/lib/readings";
import { repricePlan } from "@/lib/reread";
import { getCheatSheets } from "@/lib/server/cheat-sheet";
import { getAvailability } from "@/lib/server/context";
import { againDue, rereadGames } from "@/lib/server/extra-books";
import { priceOptions } from "@/lib/server/learn";
import { keepRules } from "@/lib/server/price-log";
import { propLineFeeds } from "@/lib/server/propline";
import { noteReadings, readReadings, readWorths, saveWorths } from "@/lib/server/readings";
import { getPayouts } from "@/lib/server/reference";
import { savedBoard, savedLeagues, withBooks } from "@/lib/server/saved-board";
import { saveShown, syncedPicks } from "@/lib/server/shown";
import { syncedApps, syncedSettings } from "@/lib/server/sync-store";
import type { CheatSheetPayload } from "@/lib/types";

/** The last time the lines were judged, and the read it went by. */
let last: ({ at: number; read: string } & Pick<Awaited<ReturnType<typeof judgeLines>>, "candidates" | "judged" | "opts">) | null = null;
/** Games start and prices run out, so with nothing newer read it doesn't stand for longer than this either. */
const LAST_KEEP_MS = 10 * 60_000;
/** When PropLine was last read, for a league or a game: this desk or the other may have since. */
const lastRead = async (): Promise<string> => (await propLineFeeds()).flatMap((f) => [f.fetchedAt, ...(f.games ?? []).map((g) => g.readAt)]).reduce((a, b) => (a > b ? a : b), "");

/** Every line the desk has saved, judged as the pages judge it, and which sides that puts in front of you noted. Spends nothing. `look`: it's the check before games. */
async function judgeLines(now: number, cheat?: CheatSheetPayload, look = false) {
  const read = await lastRead();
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
  const { minEdge, minEv } = settings;
  const bars = barsFrom(payouts, minEdge, minEv);
  const { know, candidates, judged } = judgedLines(all, { shown, yours, reports: health.reports, bars, now });
  await saveShown(judged, now);
  if (look) await keepRules({ price: await priceOptions(), payouts, minEdge, minEv, reports: health.reports }, now).catch(() => undefined);
  const opts = { payouts, minEdge, minEv };
  last = { at: now, read, candidates, judged, opts };
  return {
    boards,
    candidates,
    opts,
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
export async function judgeSaved(now: number, look = false) {
  const { boards, ...judgement } = await judgeLines(now, undefined, look);
  const rows = boards.flatMap((b) => [b, ...(b.slots ?? []), ...(b.pages ?? [])].flatMap((x) => x.rows));
  const worths = withWorths(await readWorths(), judgement.candidates, now);
  await saveWorths(worths);
  await noteReadings(newReadings(rows, judgement.candidates, await readReadings(now), worths, now), now);
  return judgement;
}
export type Judgement = Awaited<ReturnType<typeof judgeSaved>>;

/** The same, once the sportsbooks have been asked again about the games whose picks hang on prices too old for them (see repricePlan in lib/reread). `look`: it's the check before games. */
export async function judgeFresh(look = false): Promise<Judgement> {
  const now = Date.now();
  const found = await judgeSaved(now, look);
  return (await rereadGames(repricePlan(found.judged, now))) ? judgeSaved(Date.now(), look) : found;
}

/** What a page would put first now: the picks the desk would play together, then the other good ones and those to check in the app, the best first. */
export async function bestNow(now: number): Promise<PickCandidate[]> {
  if (!last || now - last.at > LAST_KEEP_MS || last.read !== (await lastRead())) await judgeLines(now);
  const { candidates, judged, opts } = last!;
  const good = judged.filter((j) => isGood(j.verdict) || j.verdict === "number").sort(byVerdict);
  return [...(tonightCall(candidates, { ...opts, now }).entry?.legs ?? []), ...good].map((x) => x.c);
}

/** Whether a page about to show these lines should get newer prices for some of them. Reads nothing new. */
export async function pricesDue(cheat: CheatSheetPayload): Promise<boolean> {
  const now = Date.now();
  return againDue(repricePlan((await judgeLines(now, cheat)).judged, now), now);
}
