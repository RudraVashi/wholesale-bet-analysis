/**
 * Goes over the price log with the desk's own rules: what it would have picked, what became of every line it judged, and
 * how the ideas that run next to the rules are doing.
 *
 *   npm run replay                                   the last 7 game days in the log
 *   npm run replay -- --from 2026-12-24 --to 2026-12-31 --league NBA
 *   npm run replay -- --day 2026-12-24 --save        what the desk runs by itself every morning
 *   npm run replay -- --evenings                     the evenings kept for the tests, gone over again
 *   npm run replay -- --accept                       takes what comes out of them now as right, after a fix that changes it
 *
 * Each league's day is gone over in a program of its own, a few at a time. Asks ESPN for box scores it doesn't have yet,
 * and nothing else: no prices are read and no credits spent.
 */
import { fork } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { availableParallelism, constants, setPriority } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { BOX_LEAGUES, type BoxLeague } from "@/lib/box-scores";
import { IDEAS, RULES_ID } from "@/lib/ideas";
import { ideaScore, together, type ScoredLeague } from "@/lib/scorebook";

const { values: args } = parseArgs({
  options: { from: { type: "string" }, to: { type: "string" }, day: { type: "string" }, league: { type: "string" }, save: { type: "boolean" }, evenings: { type: "boolean" }, accept: { type: "boolean" }, one: { type: "string" }, json: { type: "boolean" } },
});

/** The desk's folder of saved files is set in .env.local, which Next reads and a script doesn't. Nothing else in it is looked at. */
function sharedFolder(): void {
  const file = path.join(process.cwd(), ".env.local");
  if (process.env.DESK_SHARED_DIR || !existsSync(file)) return;
  const set = /^\s*DESK_SHARED_DIR\s*=\s*(.*)$/m.exec(readFileSync(file, "utf8"))?.[1];
  if (set) process.env.DESK_SHARED_DIR = set.trim().replace(/^["']|["']$/g, "");
}

interface OneDay {
  league: BoxLeague;
  day: string;
  scored: ScoredLeague | null;
  waiting: number;
  ms: number;
}

/** One league's day, in this program. */
async function one(league: BoxLeague, day: string): Promise<OneDay> {
  const { scoreLeague } = await import("@/lib/server/scorebook");
  const { keepScores, logSaved } = await import("@/lib/server/price-log");
  const from = performance.now();
  const got = await scoreLeague(league, day);
  if (got && args.save) {
    keepScores(league, day, got.lines, got.spare);
    await logSaved();
    const { keepEvening } = await import("@/lib/server/evenings");
    // Something for the tests: the night is scored without it.
    await keepEvening(league, day, got.lines).catch((err: unknown) => console.error(`${league} on ${day} wasn't kept for the tests: ${err instanceof Error ? err.message : String(err)}`));
  }
  return { league, day, scored: got?.scored ?? null, waiting: got?.waiting ?? 0, ms: Math.round(performance.now() - from) };
}

/** The same in a program of its own. */
const apart = (league: BoxLeague, day: string): Promise<OneDay> =>
  new Promise((resolve, reject) => {
    const child = fork(process.argv[1]!, ["--one", `${league}|${day}`, ...(args.save ? ["--save"] : [])]);
    // It uses a whole processor for minutes: whatever else is running goes first.
    if (child.pid) setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL);
    child.once("message", (m) => resolve(m as OneDay));
    child.once("error", reject);
    child.once("exit", (code) => reject(new Error(`${league} on ${day} ended with ${code}`)));
  });

/** The newest of the evenings kept for the tests, gone over again: what the desk said of each then, and says now. */
const TESTED_EVENINGS = 3;
async function again(): Promise<void> {
  const { accept, evenings, sayAgain } = await import("@/lib/server/evenings");
  const names = await evenings();
  if (args.accept) for (const name of names) await accept(name);
  const said = await Promise.all(names.slice(0, TESTED_EVENINGS).map(sayAgain));
  if (args.json) return console.log(JSON.stringify(said));
  for (const { name, was, now } of said) console.log(`${name}: ${now.length} looks, ${JSON.stringify(was) === JSON.stringify(now) ? "as before" : "not what it said before"}`);
}

const pct = (p: number) => (p * 100).toFixed(1);

function report(days: ScoredLeague[]): void {
  const bands = days.flatMap((d) => d.bands);
  console.log(`\n${days.reduce((n, d) => n + d.lines, 0).toLocaleString("en-US")} lines in ${days.reduce((n, d) => n + d.games, 0)} games\n`);
  console.log("How often the likelier side hit, by what the sportsbooks said when it was found and at the start:");
  for (const app of [...new Set(bands.map((b) => b.app))]) {
    for (const when of ["found", "start"] as const) {
      const t = together(bands.filter((b) => b.app === app && b.when === when && b.from === 0));
      if (t) console.log(`  ${app.padEnd(10)} ${when.padEnd(5)}  ${String(t.n).padStart(6)} lines  said ${pct(t.said)}  the desk ${pct(t.counted)}  hit ${pct(t.hit)}  (give or take ${pct(t.se)})`);
    }
  }
  console.log("\nWhat the rules and the ideas would have picked:");
  for (const { id, name } of [{ id: RULES_ID, name: "The rules" }, ...IDEAS]) {
    const picks = days.flatMap((d) => d.picks[id] ?? []);
    const [done, closed, later] = [picks.filter((p) => p.result === "hit" || p.result === "miss"), picks.filter((p) => p.close != null), picks.filter((p) => p.later != null)];
    const mean = (xs: number[]) => (xs.length ? pct(xs.reduce((s, x) => s + x, 0) / xs.length) : "  - ");
    console.log(`  ${name}\n    ${picks.length} picks said ${mean(picks.map((p) => p.said))}, ${mean(later.map((p) => p.later!))} five minutes on, ${mean(closed.map((p) => p.close!))} at the start; ${done.filter((p) => p.result === "hit").length} of ${done.length} hit`);
    const idea = IDEAS.find((i) => i.id === id);
    const s = idea && ideaScore(idea, days);
    if (s?.gap != null) console.log(`    ${idea!.kind === "fewer" ? "better than those it leaves out" : "what it adds, over what a pick needs"}: ${pct(s.gap)} points (give or take ${s.se === Infinity ? "?" : pct(s.se!)}), ${s.verdict}`);
  }
}

async function main(): Promise<void> {
  sharedFolder();
  if (args.one) {
    const [league, day] = args.one.split("|") as [BoxLeague, string];
    process.send!(await one(league, day), () => process.exit(0));
    return;
  }
  if (args.evenings || args.accept) return again();
  const { logDays } = await import("@/lib/server/price-log");
  const days = args.day ? [args.day] : (await logDays()).filter((d) => (!args.from || d >= args.from) && (!args.to || d <= args.to)).slice(args.from || args.to ? 0 : -7);
  const leagues = args.league ? [args.league.toUpperCase() as BoxLeague] : [...BOX_LEAGUES];
  const queue = days.flatMap((day) => leagues.map((league) => ({ league, day })));
  if (!queue.length) return console.log("The price log has nothing on those days.");
  const got: OneDay[] = [];
  const failed: string[] = [];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      try {
        const r = await apart(next.league, next.day);
        got.push(r);
        if (r.scored && !args.json) console.log(`${r.day} ${r.league}: ${r.scored.looks} looks, ${r.scored.lines} lines, ${(r.ms / 1000).toFixed(0)}s${r.waiting ? `, ${r.waiting} games not over` : ""}`);
      } catch (err) {
        failed.push(err instanceof Error ? err.message : String(err));
      }
    }
  };
  // The morning's own run leaves the PC to whoever is using it.
  await Promise.all(Array.from({ length: args.save ? 2 : Math.max(2, Math.min(6, Math.floor(availableParallelism() / 3))) }, worker));
  const scored = got.flatMap((r) => (r.scored ? [r.scored] : [])).sort((a, b) => (a.day + a.league < b.day + b.league ? -1 : 1));
  if (args.save) {
    const { pruneEvenings } = await import("@/lib/server/evenings");
    await pruneEvenings().catch((err: unknown) => console.error(err instanceof Error ? err.message : String(err)));
    const { saveScored } = await import("@/lib/server/scorebook");
    for (const day of days) {
      const { findings } = await saveScored(day, scored.filter((s) => s.day === day), got.reduce((n, r) => n + (r.day === day && r.scored ? r.waiting : 0), 0), failed);
      if (!args.json) for (const f of findings) console.log(`${day} ${f.level.padEnd(5)} ${f.text}`);
    }
  }
  if (args.json) console.log(JSON.stringify({ got: got.map(({ scored: s, ...r }) => ({ ...r, lines: s?.lines ?? null })), failed }));
  else if (scored.length) report(scored);
  for (const f of failed) console.error(f);
  if (failed.length) process.exitCode = 1;
}

void main();
