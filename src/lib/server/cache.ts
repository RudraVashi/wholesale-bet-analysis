import "server-only";
import { promises as fs } from "fs";
import path from "path";

/** Small JSON file store under .cache/ (gitignored). Survives dev restarts so refreshes don't re-spend credits. */

const CACHE_DIR = path.join(process.cwd(), ".cache");

function fileFor(key: string) {
  return path.join(CACHE_DIR, `${key.replace(/[^a-zA-Z0-9._-]/g, "_")}.json`);
}

export async function readJson<T>(key: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(fileFor(key), "utf8")) as T;
  } catch {
    return null;
  }
}

let seq = 0;

export async function writeJson<T>(key: string, data: T): Promise<void> {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  const file = fileFor(key);
  // A temp name per write: two saves of the same key at once must not share one.
  const tmp = `${file}.${process.pid}.${++seq}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data), "utf8");
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(tmp, file);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      // Windows won't replace a file another save is replacing at that moment; try again shortly.
      if (attempt < 4 && (code === "EPERM" || code === "EBUSY" || code === "EACCES")) {
        await new Promise((r) => setTimeout(r, 25 * (attempt + 1)));
        continue;
      }
      await fs.rm(tmp, { force: true }).catch(() => undefined);
      throw err;
    }
  }
}

export async function listKeys(prefix: string): Promise<string[]> {
  try {
    const files = await fs.readdir(CACHE_DIR);
    return files
      .filter((f) => f.endsWith(".json") && f.startsWith(prefix))
      .map((f) => f.slice(0, -5));
  } catch {
    return [];
  }
}

/**
 * Removes cached API answers. Keeps the credit ledger so the budget guard still knows what is left,
 * and the synced slip, bets and settings (sync-*), which are your data, not a cache.
 */
export async function clearCache(keep: string[] = []): Promise<number> {
  let cleared = 0;
  try {
    for (const f of await fs.readdir(CACHE_DIR)) {
      if (!f.endsWith(".json")) continue;
      if (keep.some((k) => f === `${k}.json`) || f.startsWith("sync-")) continue;
      await fs.unlink(path.join(CACHE_DIR, f));
      cleared += 1;
    }
  } catch {
    // nothing cached yet
  }
  return cleared;
}
