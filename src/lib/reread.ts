import { countedOf, likelierSides, missReason, wasGood, WORTH, type PickCandidate } from "@/lib/pick";
import { tonightCall, type CallOptions } from "@/lib/plain";
import { lineId, settledBy } from "@/lib/readings";

/**
 * Which picks' numbers the check before games reads again, and when that's worth a credit: when an entry
 * hangs on numbers it read a while ago. The entry is shown only if PrizePicks still has them. Pure.
 */

/** What one credit reads. */
export const REREAD_PICKS = 6;
/** Picks that turned good since their number was read, tried one at a time: the best few are enough. */
const TRY = 8;

export interface RereadOptions extends Omit<CallOptions, "settled"> {
  /** Lines read for an entry already tonight (see Night.sure). */
  sure: Iterable<string>;
  /**
   * The credit has no better use left tonight, so it may also go to a pick that turned good after its
   * number was read. PrizePicks has mostly changed those: one in an entry is a long shot, two never are.
   */
  late: boolean;
}

/** The picks to read again now: an entry's own first, then others that would be good, for the same credit. Empty when nothing's worth it. */
export function rereadPlan(candidates: PickCandidate[], { sure, late, ...call }: RereadOptions): PickCandidate[] {
  const { now } = call;
  const settled = settledBy(sure, now);
  // One that only the free list has can't be asked for: the list itself will tell.
  const picks = likelierSides(candidates).filter((c) => settled(c) || lineId(c) != null);
  const open = new Map(picks.filter((c) => !settled(c)).map((c) => [c.propKey, c]));
  if (open.size === 0) return [];

  const ifStill = (c: PickCandidate): PickCandidate => ({ ...c, lineAsOf: new Date(now).toISOString(), was: countedOf(c) });
  const good = [...open.values()]
    .filter((c) => countedOf(c) >= WORTH && missReason(ifStill(c), { now, threshold: 0 }) === null)
    .sort((a, b) => Number(wasGood(b)) - Number(wasGood(a)) || countedOf(b) - countedOf(a));
  // As things stand if PrizePicks still has the numbers of these picks.
  const entryIf = (still: PickCandidate[]) => {
    const keys = new Set(still.map((c) => c.propKey));
    return tonightCall(
      picks.map((c) => (keys.has(c.propKey) ? ifStill(c) : c)),
      { ...call, settled: (c) => !open.has(c.propKey) },
    );
  };

  const lasting = good.filter(wasGood);
  let found = entryIf(lasting);
  // An entry from numbers just read needs nothing.
  if (found.entry && !found.recheck) return [];
  if (!found.entry && late) {
    for (const c of good.filter((g) => !wasGood(g)).slice(0, TRY)) {
      found = entryIf([...lasting, c]);
      if (found.entry) break;
    }
  }
  if (!found.entry) return [];
  const own = found.entry.legs.flatMap((l) => open.get(l.c.propKey) ?? []);
  const mine = new Set(own.map((c) => c.propKey));
  return [...own, ...good.filter((c) => !mine.has(c.propKey))].slice(0, REREAD_PICKS);
}
