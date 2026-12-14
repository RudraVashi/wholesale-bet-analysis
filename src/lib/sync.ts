import { withLocked, type PickRecord } from "@/lib/pick";

/**
 * Keeping the desk the same on every device (your PC and your phone).
 *
 * The server holds one numbered version of each synced item. A device sends
 * its edit along with the version it started from; if someone else saved in
 * between, the server says so and the device merges. Bets and Pick of the
 * Day records merge by id, so nothing logged on either device is lost; the
 * slip, combo and settings take the most recent edit.
 */

export const SYNC_KEYS = ["desk.settings.v1", "desk.slip.v1", "desk.ledger.v1", "desk.picks.v1", "desk.combo.v1"] as const;
export type SyncKey = (typeof SYNC_KEYS)[number];
export const isSyncKey = (k: string): k is SyncKey => (SYNC_KEYS as readonly string[]).includes(k);

export interface SyncItem {
  rev: number;
  value: unknown;
  updatedAt: string;
}

/** Server answer to a save: stored, or someone else saved first. */
export type PutResult = { ok: true; rev: number } | { ok: false; current: SyncItem };

const byTime = (a: string | undefined, b: string | undefined) => (Date.parse(b ?? "") || 0) - (Date.parse(a ?? "") || 0);

/** Union by id; where both have an item, this device's copy wins. Newest first by `placedAt` when present. */
export function mergeById<T extends { id: string; placedAt?: string }>(theirs: T[], mine: T[]): T[] {
  const mineIds = new Set(mine.map((x) => x.id));
  const out = [...mine, ...theirs.filter((x) => !mineIds.has(x.id))];
  return out.some((x) => x.placedAt) ? out.sort((a, b) => byTime(a.placedAt, b.placedAt)) : out;
}

/** Pick of the Day records: a graded copy beats an open one, and each game day keeps its first-locked pick and lean. */
export function mergePicks(theirs: PickRecord[], mine: PickRecord[]): PickRecord[] {
  const best = new Map<string, PickRecord>();
  for (const r of [...theirs, ...mine]) {
    const prev = best.get(r.id);
    if (!prev || (prev.result === "open" && r.result !== "open") || (r.result !== "open" && mine.includes(r))) best.set(r.id, r);
  }
  const oldestFirst = [...best.values()].sort((a, b) => Date.parse(a.lockedAt) - Date.parse(b.lockedAt));
  return oldestFirst.reduce<PickRecord[]>((acc, r) => withLocked(acc, r), []);
}

/**
 * Two versions of one item to one. `synced` is whether this device had
 * synced the item before: if not, the other devices' copy is the one to keep
 * (except bets and picks, which always merge).
 */
export function resolveConflict(key: SyncKey, theirs: unknown, mine: unknown, synced: boolean): unknown {
  if (key === "desk.ledger.v1" && Array.isArray(theirs) && Array.isArray(mine)) return mergeById(theirs, mine);
  if (key === "desk.picks.v1" && Array.isArray(theirs) && Array.isArray(mine)) return mergePicks(theirs as PickRecord[], mine as PickRecord[]);
  if (mine == null) return theirs;
  return synced ? mine : theirs;
}
