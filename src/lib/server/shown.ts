import "server-only";
import type { LedgerBet, PropRef } from "@/lib/ledger";
import type { Judged } from "@/lib/plain";
import { readJson, writeJson } from "@/lib/server/cache";
import { readEachSynced } from "@/lib/server/sync-store";
import { noteShown, picksOfYours, type Shown, type Yours } from "@/lib/shown";

/** The side of each line the desk has been showing (see lib/shown), kept for both desks, and the picks you're on. */

const KEY = "shown";
/** As long as the saved lines are kept. */
const KEEP_MS = 6 * 3_600_000;

export async function readShown(now = Date.now()): Promise<Shown> {
  const all = (await readJson<Shown>(KEY)) ?? {};
  return Object.fromEntries(Object.entries(all).filter(([, s]) => Date.parse(s.startsAt ?? "") + KEEP_MS > now));
}

/** Remembers what these picks put in front of you. */
export async function saveShown(judged: Judged[], now: number): Promise<void> {
  const next = noteShown(await readShown(now), judged, now);
  if (next) await writeJson(KEY, next);
}

/** What's on your slip and in your open entries, as last synced from your devices, on both desks: an alert mustn't go against either. */
export async function syncedPicks(): Promise<Yours> {
  const all = async <T,>(key: "desk.slip.v1" | "desk.ledger.v1") => (await readEachSynced(key)).flatMap(({ value }) => (Array.isArray(value) ? (value as T[]) : []));
  return picksOfYours(await all<PropRef>("desk.slip.v1"), await all<LedgerBet>("desk.ledger.v1"));
}
