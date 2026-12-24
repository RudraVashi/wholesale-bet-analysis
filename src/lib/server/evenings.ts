import "server-only";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { appChance } from "@/lib/apps";
import { countedOf } from "@/lib/pick";
import { looksIn, type Look } from "@/lib/replay";
import type { LineScore } from "@/lib/scorebook";
import { folderFor } from "@/lib/server/cache";
import { logIn } from "@/lib/server/price-log";
import { filesOf, looksOf, type Entry } from "@/lib/server/scorebook";

/**
 * Real evenings for the tests. After going over a night the desk keeps a few of its looks from just before the busiest
 * start, with what it made of every line, and each test run goes over them again: a change that alters a pick on a real
 * night shows up before it's on your phone. Made-up data never has the odd things real prices do. They stay on this PC,
 * so a copy of the project without them skips that test. PropLine's prices only: its spare's can't be kept.
 */

const FOLDER = "evenings";
const MIN = 60_000;
/** Looks of an evening, and how far apart. */
const LOOKS = 5;
const APART_MS = 6 * MIN;
/** Evenings kept, the newest first. */
const KEEP = 6;
/** Lines this good are written out, to see what changed. */
const NEAR = 0.53;

/** Says two long lists are the same, or not. */
const printOf = (lines: string[]) => createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 16);

/** What the desk made of a look: the better lines in words, and a print of all of them. */
function saidOf({ judged, at }: Look): string[] {
  const print = printOf(judged.map(({ c, verdict }) => `${c.key}|${c.side}|${c.fair.toFixed(4)}|${countedOf(c).toFixed(4)}|${verdict}`));
  const near = judged.filter((j) => countedOf(j.c) >= NEAR).map(({ c, verdict }) => `${c.player} ${c.side} ${c.line} ${c.stat}: ${countedOf(c).toFixed(4)}, ${verdict}`);
  return [`${new Date(at).toISOString()}: ${judged.length} lines, ${print}`, ...near.sort()];
}
/** The same for the other apps' lines, of one look: there are thousands. */
const appsSaid = ({ apps, index, opts }: Look): string[] => [`${apps.length} lines at the other apps, ${printOf(apps.map((l) => `${l.app}|${l.player}|${l.stat}|${l.line}|${appChance(l, index, opts)?.over.toFixed(4)}`))}`];

/** The start most of these lines have. */
function busiestStart(lines: LineScore[]): number {
  const n = Map.groupBy(lines.filter((l) => l.app === "prizepicks"), (l) => l.startsAt);
  return Date.parse([...n].sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? "");
}

const inFolder = (name: string) => path.join(folderFor(FOLDER), name);
const partsOf = (name: string) => ({ day: name.slice(0, 10), league: name.slice(11) });

/** The names of the evenings there are, the newest first: "2026-12-25-NBA". */
export const evenings = async (): Promise<string[]> => (await fs.readdir(folderFor(FOLDER)).catch(() => [] as string[])).filter((n) => /^\d{4}-\d\d-\d\d-[A-Z]+$/.test(n)).sort().reverse();

/** Goes over an evening again. `was`: what the desk said of it before. */
export async function sayAgain(name: string): Promise<{ name: string; was: string[][] | null; now: string[][] }> {
  const { day, league } = partsOf(name);
  const now: string[][] = [];
  let last: Look | null = null;
  for await (const look of looksOf(league, day, await logIn(inFolder(name)))) {
    now.push(saidOf(look));
    last = look;
  }
  if (last) now.push(appsSaid(last));
  const was = await fs.readFile(path.join(inFolder(name), "said.json"), "utf8").then((s) => JSON.parse(s) as string[][], () => null);
  return { name, was, now };
}

/** Takes what the desk says of an evening now as what it should say. For a fix that's meant to change it. */
export async function accept(name: string): Promise<void> {
  const { now } = await sayAgain(name);
  await fs.writeFile(path.join(inFolder(name), "said.json"), JSON.stringify(now, null, 1));
}

/** Drops the evenings there are too many of. Once a run: two at a time get in each other's way. */
export async function pruneEvenings(): Promise<void> {
  for (const old of (await evenings()).slice(KEEP)) await fs.rm(inFolder(old), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

/**
 * Keeps a few looks of a league's night. False when there weren't enough before its busiest start. One that's kept
 * already stays as it is, however often its night is gone over: only accept() changes what the desk should say of it.
 */
export async function keepEvening(league: string, day: string, lines: LineScore[]): Promise<boolean> {
  const name = `${day}-${league}`;
  if (await fs.stat(path.join(inFolder(name), "said.json")).catch(() => null)) return true;
  const start = busiestStart(lines);
  const files = (await filesOf(league, day)).filter((f) => !f.spare);
  const looks: Entry[] = [];
  for (const f of looksIn(files.filter((x) => x.kind === "lines")).reverse()) {
    if (f.at < start && start - f.at <= LOOKS * 2 * APART_MS && looks.length < LOOKS && !(looks.at(-1) && looks.at(-1)!.at - f.at < APART_MS)) looks.push(f);
  }
  if (looks.length < 2) return false;
  // With each look go the apps' lines and the rules it went by: the newest by then, which are saved moments after it.
  const by = (kind: Entry["kind"], at: number) => files.findLast((x) => x.kind === kind && x.at <= at + 5_000) ?? files.find((x) => x.kind === kind);
  const all = new Set([...looks, ...looks.flatMap((f) => [by("apps", f.at), by("rules", f.at)])].flatMap((f) => f?.path ?? []));
  await fs.mkdir(inFolder(name), { recursive: true });
  for (const from of all) await fs.copyFile(from, path.join(inFolder(name), path.basename(from)));
  await accept(name);
  return true;
}
