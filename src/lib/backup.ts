/**
 * A backup file of everything the desk keeps in the browser: settings, slip,
 * ledger, Pick of the Day record, combo and small preferences. Device-sync
 * bookkeeping and the results cache are left out; both rebuild themselves.
 */

export const BACKUP_APP = "edge-desk";
export const BACKUP_VERSION = 1;
const PREFIX = "desk.";
/** Not worth keeping: sync bookkeeping (device-specific) and the leg-results cache. */
export const BACKUP_SKIP: readonly string[] = ["desk.sync.v1", "desk.grades.v1"];

export interface Backup {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: string;
  data: Record<string, unknown>;
}

export interface BackupSummary {
  exportedAt: string;
  bets: number;
  slipLegs: number;
  picks: number;
  settings: boolean;
  keys: number;
}

export const backupKey = (k: string) => k.startsWith(PREFIX) && !BACKUP_SKIP.includes(k);

/** From raw localStorage strings. Unreadable values are left out. */
export function makeBackup(raw: Record<string, string | null>, now: Date): Backup {
  const data: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!backupKey(k) || v == null) continue;
    try {
      data[k] = JSON.parse(v);
    } catch {
      // Not JSON: not something the desk wrote.
    }
  }
  return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now.toISOString(), data };
}

const arr = (v: unknown) => (Array.isArray(v) ? v.length : 0);

export function summarizeBackup(b: Backup): BackupSummary {
  return {
    exportedAt: b.exportedAt,
    bets: arr(b.data["desk.ledger.v1"]),
    slipLegs: arr(b.data["desk.slip.v1"]),
    picks: arr(b.data["desk.picks.v1"]),
    settings: b.data["desk.settings.v1"] != null,
    keys: Object.keys(b.data).length,
  };
}

/** What each known key must be, so a wrong or damaged file is refused before anything is replaced. */
const SHAPE: Record<string, "array" | "object"> = {
  "desk.ledger.v1": "array",
  "desk.slip.v1": "array",
  "desk.picks.v1": "array",
  "desk.combo.v1": "object",
  "desk.settings.v1": "object",
};

export function parseBackup(text: string): { ok: true; backup: Backup; summary: BackupSummary } | { ok: false; error: string } {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return { ok: false, error: "That file isn't a backup (it isn't JSON)." };
  }
  const o = v as Partial<Backup> | null;
  if (!o || typeof o !== "object" || o.app !== BACKUP_APP || !o.data || typeof o.data !== "object" || Array.isArray(o.data)) {
    return { ok: false, error: "That file isn't an Edge Desk backup." };
  }
  if (typeof o.version !== "number" || o.version > BACKUP_VERSION) {
    return { ok: false, error: "That backup is from a newer version of the desk. Update the desk, then restore it." };
  }
  const data: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(o.data)) {
    if (!backupKey(k)) continue;
    const want = SHAPE[k];
    if (want === "array" && !Array.isArray(val)) return { ok: false, error: `The backup is damaged (${k} isn't a list). Nothing was changed.` };
    if (want === "object" && (val == null || typeof val !== "object" || Array.isArray(val))) {
      return { ok: false, error: `The backup is damaged (${k}). Nothing was changed.` };
    }
    data[k] = val;
  }
  if (!Object.keys(data).length) return { ok: false, error: "That backup is empty." };
  const backup: Backup = { app: BACKUP_APP, version: o.version, exportedAt: typeof o.exportedAt === "string" ? o.exportedAt : "", data };
  return { ok: true, backup, summary: summarizeBackup(backup) };
}
