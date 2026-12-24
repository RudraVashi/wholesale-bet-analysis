import "server-only";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { brotliCompress, brotliDecompress, constants } from "node:zlib";
import { fromSpare, logName, packApps, packLines, readLogName, type LogFile, type PackedApps, type PackedLines } from "@/lib/price-log";
import type { AppLine } from "@/lib/apps";
import type { SavedLeague } from "@/lib/propline";
import { folderFor, readJson, writeJson } from "@/lib/server/cache";
import { gameDay } from "@/lib/track";

/**
 * The price log on disk (see lib/price-log): a folder for each day (US Eastern), a file for each read of a league.
 * On the busiest evening of Dec 23, 2026 a read of the NBA came to 190 KB, and a day to about 30 MB. Saving takes a
 * twentieth of a second and nothing waits for it. When it fails the desk goes on as before, and says so on the pages and to
 * the phone (see logTrouble).
 */

const FOLDER = "prices";
const DAY = 86_400_000;
/** The spare's terms let its prices be kept for 90 days, PropLine's for as long as they're of use here. */
const KEEP = { spare: 85, own: 400 } as const;

const shrink = promisify(brotliCompress);
const grow = promisify(brotliDecompress);
const QUALITY = { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } };

const dayFolder = (day: string) => path.join(folderFor(FOLDER), day);
const dayOf = (at: number) => gameDay(new Date(at).toISOString());

/** One for the whole program: the pages and the check before games each have a copy of this code. */
const kept = globalThis as { deskLogTrouble?: { at: string; why: string } | null };
/** Since when files can't be saved, and what went wrong with the last one. Null once one has been since. */
export const logTrouble = () => kept.deskLogTrouble ?? null;

const going = new Set<Promise<void>>();
/** Until everything handed in so far is on disk. */
export const logSaved = async (): Promise<void> => void (await Promise.all(going));

function put(file: LogFile, make: () => unknown): void {
  const saving = (async () => {
    try {
      const folder = dayFolder(dayOf(file.at));
      await fs.mkdir(folder, { recursive: true });
      const to = path.join(folder, logName(file));
      const packed = await shrink(Buffer.from(JSON.stringify(make())), QUALITY);
      // Under another name until it's whole, so a crash leaves nothing that looks like a read.
      await fs.writeFile(`${to}.part`, packed);
      await fs.rename(`${to}.part`, to);
      kept.deskLogTrouble = null;
    } catch (err) {
      const [first, at] = [logTrouble()?.at, new Date(file.at).toISOString()];
      kept.deskLogTrouble = { at: first && first < at ? first : at, why: err instanceof Error ? err.message : "it couldn't be saved" };
    }
  })();
  going.add(saving);
  void saving.finally(() => going.delete(saving));
}

/** Keeps a league's prices and board as they are from now on. */
export function keepLines(league: string, saved: SavedLeague, now = Date.now()): void {
  put({ at: now, league, kind: "lines", spare: fromSpare(saved) }, () => packLines(league, saved, new Date(now).toISOString()));
}

/** Keeps a league's lines at the other apps. */
export function keepApps(league: string, read: { at: string; lines: AppLine[] }, spare: boolean, now = Date.now()): void {
  put({ at: now, league, kind: "apps", spare }, () => packApps(league, read, new Date(now).toISOString()));
}

/** Keeps how a league's lines turned out, in the game day's own folder. Scoring a day again replaces it. */
export function keepScores(league: string, day: string, lines: object[], spare: boolean): void {
  put({ at: Date.parse(`${day}T23:59:59.000Z`), league, kind: "scores", spare }, () => ({ v: 1, kind: "scores", league, day, lines }));
}

/** The rules last kept, by either desk. */
const LAST_RULES = "prices-rules";
/**
 * Keeps what else the chances hang on, when it isn't what it was. Each day begins with them. Two desks have settings of
 * their own, so only a look before games keeps its rules, and the other's next look puts its own back.
 */
export async function keepRules(rules: object, now = Date.now()): Promise<void> {
  const said = createHash("sha256").update(`${dayOf(now)} ${JSON.stringify(rules)}`).digest("hex");
  if ((await readJson<string>(LAST_RULES)) === said) return;
  await writeJson(LAST_RULES, said);
  put({ at: now, league: "ALL", kind: "rules", spare: false }, () => ({ v: 1, kind: "rules", at: new Date(now).toISOString(), ...rules }));
}

/** A folder's files in order of time. */
export async function logIn(folder: string): Promise<(LogFile & { path: string })[]> {
  const names = await fs.readdir(folder).catch(() => [] as string[]);
  return names
    .sort()
    .flatMap((name) => {
      const file = readLogName(name);
      return file ? [{ ...file, path: path.join(folder, name) }] : [];
    });
}
/** A day's. */
export const logOf = (day: string) => logIn(dayFolder(day));

/** The days there are files of. */
export const logDays = async (): Promise<string[]> => (await fs.readdir(folderFor(FOLDER)).catch(() => [] as string[])).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)).sort();

export const readLog = async <T = PackedLines | PackedApps>(file: string): Promise<T> => JSON.parse((await grow(await fs.readFile(file))).toString("utf8")) as T;

/** Deletes what has been kept long enough. Says how many files that was. */
export async function pruneLog(now = Date.now()): Promise<number> {
  let gone = 0;
  for (const day of await logDays()) {
    const age = (Date.parse(dayOf(now)) - Date.parse(day)) / DAY;
    if (age <= KEEP.spare) continue;
    for (const f of await logOf(day)) {
      if (age <= KEEP.own && !f.spare) continue;
      await fs.rm(f.path, { force: true });
      gone += 1;
    }
    // Only goes when it's empty.
    await fs.rmdir(dayFolder(day)).catch(() => undefined);
  }
  return gone;
}
