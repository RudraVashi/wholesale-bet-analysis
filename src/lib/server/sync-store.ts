import "server-only";
import { APP_IDS, type AppId } from "@/lib/apps";
import { readEach, readJson, writeJson } from "@/lib/server/cache";
import { mergeSettings, type DeskSettings } from "@/lib/settings";
import { SYNC_KEYS, type PutResult, type SyncItem, type SyncKey } from "@/lib/sync";

/** Synced items live in .cache/sync-*.json (gitignored). Clearing the API cache leaves them alone. */
export const SYNC_FILE_PREFIX = "sync-";
const fileKey = (key: SyncKey) => `${SYNC_FILE_PREFIX}${key}`;

export async function readSynced(): Promise<Partial<Record<SyncKey, SyncItem>>> {
  const out: Partial<Record<SyncKey, SyncItem>> = {};
  await Promise.all(
    SYNC_KEYS.map(async (k) => {
      const item = await readJson<SyncItem>(fileKey(k));
      if (item) out[k] = item;
    }),
  );
  return out;
}

export async function readSyncedItem(key: SyncKey): Promise<SyncItem | null> {
  return readJson<SyncItem>(fileKey(key));
}

/** Your settings, as last synced from your devices. */
export async function syncedSettings(): Promise<DeskSettings> {
  return mergeSettings((await readSyncedItem("desk.settings.v1"))?.value as Partial<DeskSettings> | null | undefined);
}

/** What each desk has of an item. A PC desk that shares the phone's folder knows what's on your phone's slip too. */
export const readEachSynced = (key: SyncKey): Promise<SyncItem[]> => readEach<SyncItem>(fileKey(key));

/** The other apps to alert you about: whichever desk looks, the alert goes to the same phone, so one left out on either is left out. */
export async function syncedApps(): Promise<AppId[]> {
  const each = (await readEachSynced("desk.settings.v1")).map((i) => mergeSettings(i.value as Partial<DeskSettings> | null).apps);
  return APP_IDS.filter((app) => each.every((apps) => apps.includes(app)));
}

// One save at a time per item, so two quick saves can't both claim the same version.
const queues = new Map<SyncKey, Promise<unknown>>();

export function saveSynced(key: SyncKey, value: unknown, baseRev: number | null): Promise<PutResult> {
  const run = async (): Promise<PutResult> => {
    const current = await readJson<SyncItem>(fileKey(key));
    if (current && current.rev !== baseRev) return { ok: false, current };
    const rev = (current?.rev ?? 0) + 1;
    await writeJson<SyncItem>(fileKey(key), { rev, value, updatedAt: new Date().toISOString() });
    return { ok: true, rev };
  };
  const next = (queues.get(key) ?? Promise.resolve()).then(run, run);
  queues.set(key, next.catch(() => undefined));
  return next;
}
