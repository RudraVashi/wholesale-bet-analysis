import "server-only";
import { spawn } from "node:child_process";
import { constants, setPriority } from "node:os";
import type { BoxLeague } from "@/lib/box-scores";
import { CHANCE_NIGHTS, nightCheck, nightFacts } from "@/lib/night-check";
import { NIGHTS, type Night } from "@/lib/pregame";
import { unpackApps, unpackLines, type LogFile, type PackedApps, type PackedLines } from "@/lib/price-log";
import { looksIn, replayer, type DeskRules, type Look } from "@/lib/replay";
import { scorebook, type LineScore, type ScoredLeague } from "@/lib/scorebook";
import type { ScoredDay } from "@/lib/scorebook-status";
import { boxScores } from "@/lib/server/box-scores";
import { listKeys, readBig, readJson, writeJson } from "@/lib/server/cache";
import { logDays, logOf, readLog } from "@/lib/server/price-log";
import { gameDay, type TrackDay } from "@/lib/track";

/**
 * Goes over a game day's price log and scores everything in it (see lib/scorebook). That takes minutes for a full
 * evening, all of it work for the processor, so it runs in a program of its own (scripts/replay.ts) and never in the one
 * that answers the pages. The desk starts it the morning after, by itself.
 */

/** Lines are judged from a day and a half ahead (see PICK_DEFAULTS), so a game day's reads began on the day before the last. */
const BACK_DAYS = 2;

const dayBefore = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

export type Entry = LogFile & { path: string };

/** The files that can say something of a league's games on a day. */
export async function filesOf(league: string, day: string): Promise<Entry[]> {
  const files = await Promise.all(Array.from({ length: BACK_DAYS + 1 }, (_, i) => logOf(dayBefore(day, BACK_DAYS - i))));
  return files.flat().filter((f) => f.league === league || f.kind === "rules");
}

/** What a look saves itself, the apps' lines and the rules it went by, is on file moments after its prices. */
const SAVED_WITH_MS = 5_000;

/** Goes through some files in order: the newest by a time, once for each. Before the first one was saved that's it. */
function newestBy(files: Entry[]): (by: number) => Entry | null {
  let next = 0;
  return (by) => {
    const from = next;
    while (next < files.length && (next === 0 || files[next]!.at <= by)) next += 1;
    return next > from ? files[next - 1]! : null;
  };
}

/** Every look these files have at a league's games of a day, in order. */
export async function* looksOf(league: string, day: string, files: Entry[]): AsyncGenerator<Look> {
  const [rules, apps] = (["rules", "apps"] as const).map((kind) => newestBy(files.filter((f) => f.kind === kind)));
  const desk = replayer(league, day);
  for (const f of looksIn(files.filter((f) => f.kind === "lines"))) {
    const [r, a] = [rules!(f.at + SAVED_WITH_MS), apps!(f.at + SAVED_WITH_MS)];
    if (r) desk.rules(await readLog<DeskRules>(r.path));
    if (a) desk.apps(unpackApps(await readLog<PackedApps>(a.path)));
    const look = desk.look(unpackLines(await readLog<PackedLines>(f.path)), f.at);
    if (look && (look.judged.length || look.apps.length)) yield look;
  }
}

export interface DayScore {
  scored: ScoredLeague;
  lines: LineScore[];
  /** Some of the prices are the spare's, which can't be kept as long. */
  spare: boolean;
  /** Games that aren't over, or couldn't be read. */
  waiting: number;
}

/** One league's game day, gone over and scored. Null when the log has nothing on it. */
export async function scoreLeague(league: BoxLeague, day: string, now = Date.now()): Promise<DayScore | null> {
  const book = scorebook(league, day);
  const files = await filesOf(league, day);
  let any = false;
  for await (const look of looksOf(league, day, files)) {
    any = true;
    book.look(look);
  }
  if (!any) return null;
  const { games, waiting } = await boxScores(league, day);
  const { scored, lines } = book.done(games, now);
  const [night, listed] = await Promise.all([readJson<Night[]>(NIGHTS), readJson<TrackDay>(`track-${day}`)]);
  const of = (l: { league: string }) => l.league === league;
  const facts = nightFacts({ scored, lines, noted: night?.find((n) => n.day === day)?.picks.filter(of) ?? [], listed: Object.values(listed?.lines ?? {}).filter(of) });
  return { scored: { ...scored, waiting, facts }, lines, waiting, spare: files.some((f) => f.spare) };
}

// ---------------------------------------------------------------------------
// What's saved of it

const KEY = "scored-day-";

export const readScored = (day: string): Promise<ScoredDay | null> => readBig<ScoredDay>(`${KEY}${day}`);
/** The last days gone over, the oldest first. */
export async function scoredDays(most = 400): Promise<ScoredDay[]> {
  const keys = (await listKeys(KEY)).sort().slice(-most);
  return (await Promise.all(keys.map((k) => readBig<ScoredDay>(k)))).flatMap((d) => d ?? []);
}

/** Notes that going over a day begins, so one that never ends isn't begun forever. */
export async function noteTry(day: string, now: number): Promise<void> {
  const had = await readScored(day);
  await writeJson<ScoredDay>(`${KEY}${day}`, { day, done: false, failed: [], leagues: {}, findings: [], ...had, at: new Date(now).toISOString(), tries: (had?.tries ?? 0) + 1, open: true });
}

/** Saves what came of it, with what the desk has to say about the night. What an earlier try had of another league stays. */
export async function saveScored(day: string, got: ScoredLeague[], waiting: number, failed: string[], now = Date.now()): Promise<ScoredDay> {
  const had = await readScored(day);
  const leagues = { ...had?.leagues, ...Object.fromEntries(got.map((s) => [s.league, s])) };
  const before = (await scoredDays()).filter((d) => d.day < day && d.day >= dayBefore(day, CHANCE_NIGHTS - 1)).flatMap((d) => Object.values(d.leagues));
  const [tries, done] = [Math.max(1, had?.tries ?? 0), !failed.length && !waiting];
  const next: ScoredDay = { day, at: had?.at ?? new Date(now).toISOString(), tries, done, failed, leagues, findings: nightCheck(Object.values(leagues), before, failed, done || tries >= TRIES) };
  await writeJson(`${KEY}${day}`, next);
  return next;
}

// ---------------------------------------------------------------------------
// Every morning

const HOUR = 3_600_000;
/** A game day is over by four in the morning, US Eastern: the last games in the West are, and ESPN has their box scores. */
const OVER_MS = 28 * HOUR;
/** How many of the last days are looked after, for a PC that was off, and how often one is tried. */
const LAST_DAYS = 3;
const TRIES = 4;
const AGAIN_MS = 3 * HOUR;

/** The next day to go over: one that's over and hasn't been, or that wasn't complete the last time. */
export async function dayToScore(now: number): Promise<string | null> {
  const last = gameDay(new Date(now - OVER_MS).toISOString());
  for (const day of (await logDays()).filter((d) => d <= last && d > dayBefore(last, LAST_DAYS))) {
    const had = await readScored(day);
    // One that was begun and never ended, with the PC turned off on it, doesn't count as the last.
    if (!had || ((had.open || (!had.done && had.tries < TRIES)) && now - Date.parse(had.at) >= AGAIN_MS)) return day;
  }
  return null;
}

/** The last day that's over, once it has been gone over for good. */
export async function lastChecked(now: number): Promise<ScoredDay | null> {
  const had = await readScored(gameDay(new Date(now - OVER_MS).toISOString()));
  return had && !had.open && (had.done || had.tries >= TRIES) ? had : null;
}

/** When the program that goes over a day has ended: if it didn't get as far as saving anything, that's what is saved. */
export async function closeTry(day: string): Promise<void> {
  if ((await readScored(day))?.open) await saveScored(day, [], 0, ["it stopped before it was done"]);
}

let going = false;

/** Starts going over the next day there is, in a program of its own that gives way to everything else. One at a time. */
export async function goOver(now: number): Promise<void> {
  const day = going ? null : await dayToScore(now);
  if (!day) return;
  going = true;
  await noteTry(day, now);
  // It needs none of the keys.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/KEY|PASSCODE|TOKEN|SECRET/i.test(name))) as NodeJS.ProcessEnv;
  const child = spawn(process.execPath, ["--conditions=react-server", "--import", "tsx", "scripts/replay.ts", "--day", day, "--save"], { env, stdio: "ignore", windowsHide: true });
  child.once("spawn", () => child.pid && setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL));
  const ended = () => void closeTry(day).catch(() => undefined).finally(() => (going = false));
  child.once("exit", ended);
  // One that couldn't be started has no exit.
  child.once("error", () => child.pid ?? ended());
}
