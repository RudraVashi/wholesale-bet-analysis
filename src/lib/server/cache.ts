import "server-only";
import { promises as fs } from "fs";
import path from "path";

/** Small JSON file store under .cache/ (gitignored). Survives dev restarts so refreshes don't re-spend credits. */

const CACHE_DIR = path.join(process.cwd(), ".cache");

/**
 * Two desks on one PC (this one and the phone's) use the same API keys. With DESK_SHARED_DIR set to
 * the other's .cache folder, what comes out of a monthly allowance is kept there, along with its
 * locks, so nothing is bought or read twice: the credit count, bought lines and what's been seen of
 * them since, PrizePicks' whole board, the sportsbooks' prices and the log of them, the check before games, how
 * everything it judged turned out, a few evenings for the tests and the alerts it sends. So is the side of each line the desks have shown. The slip,
 * bets, settings and track record stay each desk's own.
 */
const SHARED = ["pp-usage", "board-", "slots-", "pages-", "books-state", "books-read", "books-feeds-", "books-finished-", "books-oddspapi-markets", "books-propline", "books-parlay", "fullboard", "pregame", "readings", "alerts", "shown", "prices", "scored", "evenings"];

/** The other desk's folder, when this one uses it. */
function sharedDir(): string | null {
  const shared = process.env.DESK_SHARED_DIR?.trim();
  return shared ? path.resolve(/* turbopackIgnore: true */ process.cwd(), shared) : null;
}
const dirFor = (key: string): string => (SHARED.some((p) => key.startsWith(p)) ? sharedDir() : null) ?? CACHE_DIR;

/** A folder of its own among the saved files, for what isn't one JSON file. */
export const folderFor = (name: string): string => path.join(/* turbopackIgnore: true */ dirFor(name), name);

const safe = (key: string) => key.replace(/[^a-zA-Z0-9._-]/g, "_");

function fileFor(key: string) {
  return path.join(dirFor(key), `${safe(key)}.json`);
}

export async function readJson<T>(key: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(fileFor(key), "utf8")) as T;
  } catch {
    return null;
  }
}

/** What each desk has under a key it keeps for itself: this one, then the other. Only the desk that uses the other's folder can tell. */
export async function readEach<T>(key: string): Promise<T[]> {
  const dirs = [...new Set([CACHE_DIR, sharedDir() ?? CACHE_DIR])];
  const each = await Promise.all(
    dirs.map((dir) =>
      fs.readFile(path.join(dir, `${safe(key)}.json`), "utf8").then(
        (s) => [JSON.parse(s) as T],
        () => [],
      ),
    ),
  );
  return each.flat();
}

const parsed = new Map<string, { at: number; size: number; data: unknown }>();

/** The same for a big file that's read far more often than it's written: parsed once for each time it was. What it gives back is shared, so never change it. */
export async function readBig<T>(key: string): Promise<T | null> {
  const file = fileFor(key);
  const st = await fs.stat(file).catch(() => null);
  if (!st) return null;
  const had = parsed.get(file);
  if (had && had.at === st.mtimeMs && had.size === st.size) return had.data as T;
  const data = await readJson<T>(key);
  if (data != null) parsed.set(file, { at: st.mtimeMs, size: st.size, data });
  return data;
}

let seq = 0;

export async function writeJson<T>(key: string, data: T): Promise<void> {
  await fs.mkdir(dirFor(key), { recursive: true });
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

/**
 * Runs `fn` only if no other request (in this process or another) holds `name`; returns null
 * when one does. A lock older than `staleMs` is from a crashed run and is taken over.
 */
export async function withLock<T>(name: string, staleMs: number, fn: () => Promise<T>): Promise<T | null> {
  await fs.mkdir(dirFor(name), { recursive: true });
  const file = path.join(dirFor(name), `${safe(name)}.lock`);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const h = await fs.open(file, "wx");
      await h.close();
      try {
        return await fn();
      } finally {
        await fs.rm(file, { force: true }).catch(() => undefined);
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      const st = await fs.stat(file).catch(() => null);
      if (!st || Date.now() - st.mtimeMs <= staleMs) return null;
      await fs.rm(file, { force: true }).catch(() => undefined);
    }
  }
  return null;
}

export async function listKeys(prefix: string): Promise<string[]> {
  try {
    const files = await fs.readdir(/* turbopackIgnore: true */ dirFor(prefix));
    return files
      .filter((f) => f.endsWith(".json") && f.startsWith(prefix))
      .map((f) => f.slice(0, -5));
  } catch {
    return [];
  }
}

/** Removes a saved answer. */
export async function removeJson(key: string): Promise<void> {
  await fs.rm(fileFor(key), { force: true }).catch(() => undefined);
}

/**
 * Not a cache: the synced slip, bets and settings (sync-*), the saved prices behind the Track
 * record (track-*), what the check before games spent and found (pregame), how what it judged turned out (scored-*), the
 * phone alerts' address and what was sent (alerts), the sides you've been shown (shown), and the extra books' reads
 * (books-*), which come out of an allowance and expire on their own, and which build the phone app runs (phone-*). The
 * price log is a folder, which this never touches.
 */
const KEPT = ["sync-", "track-", "books-", "pregame", "alerts", "shown", "scored", "phone-"];

/** Removes cached API answers, shared ones included. Keeps the credit ledger so the budget guard still knows what is left. */
export async function clearCache(keep: string[] = []): Promise<number> {
  let cleared = 0;
  for (const dir of new Set([CACHE_DIR, dirFor("board-")])) {
    for (const f of await fs.readdir(dir).catch(() => [] as string[])) {
      const key = f.slice(0, -5);
      // In another desk's folder, only what the two share.
      if (!f.endsWith(".json") || dirFor(key) !== dir || keep.includes(key) || KEPT.some((p) => key.startsWith(p))) continue;
      await fs.rm(path.join(dir, f), { force: true });
      cleared += 1;
    }
  }
  return cleared;
}
