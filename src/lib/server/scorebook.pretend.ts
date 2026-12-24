/**
 * The made-up evening of lib/evening.pretend, saved to disk the way the desk saves its prices and gone over the morning
 * after, with a pretend ESPN, a pretend phone and an empty folder. Nothing goes out. Prints what came of it, for
 * scorebook.test.ts.
 *
 *   node --conditions=react-server --import tsx src/lib/server/scorebook.pretend.ts <folder>
 */
import fs from "node:fs";
import path from "node:path";
import { appLinesAt, eveningAt, LATE, MIN, RULES_THEN, TIP } from "@/lib/evening.pretend";

const dir = path.resolve(process.argv[2]!);
process.chdir(dir);
Object.assign(process.env, { DESK_SHARED_DIR: dir });
const HOUR = 60 * MIN;
const DAY = "2026-12-25";
const iso = (t: number) => new Date(t).toISOString();

let lateOver = false;
let asked: string[] = [];
const sent: { title: string; priority: number }[] = [];
const KEYS = ["minutes", "points", "rebounds"];
const team = (abbreviation: string, players: Record<string, [number, number] | null>) => ({
  team: { abbreviation },
  statistics: [{ name: null, keys: KEYS, athletes: Object.entries(players).map(([displayName, s]) => ({ didNotPlay: !s, athlete: { id: displayName, displayName }, stats: s ? ["30", ...s.map(String)] : [] })) }],
});
const GAMES = {
  "1": { start: TIP, home: "BOS", away: "NY", players: [team("BOS", { "Left Behind": [24, 3], "Two Books": [2, 9] }), team("NY", { "Steady Edge": [9, 8], "Coin Flip": [15, 1], "Hurt Knee": null })] },
  "2": { start: LATE, home: "DEN", away: "UTAH", players: [team("DEN", { "Late Game": [30, 4] })] },
};

globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  if (url.hostname === "ntfy.sh") {
    const { title, priority } = JSON.parse(String(init?.body)) as { title: string; priority: number };
    sent.push({ title, priority });
    return new Response("{}");
  }
  const over = (id: string) => id === "1" || lateOver;
  const id = url.searchParams.get("event") as keyof typeof GAMES | null;
  asked.push(id ? `game ${id}` : `games of ${url.searchParams.get("dates")}`);
  if (!id) return Response.json({ events: Object.entries(GAMES).map(([key, g]) => ({ id: key, date: iso(g.start), status: { type: { completed: over(key), state: over(key) ? "post" : "in" } } })) });
  const g = GAMES[id];
  const competitors = [["home", g.home], ["away", g.away]].map(([homeAway, abbreviation]) => ({ homeAway, team: { abbreviation } }));
  return Response.json({ header: { id, competitions: [{ date: iso(g.start), status: { type: { completed: over(id) } }, competitors }] }, boxscore: { players: g.players } });
}) as typeof fetch;

async function main() {
  const { keepApps, keepLines, keepRules, keepScores, logDays, logOf, logSaved, logTrouble, readLog } = await import("@/lib/server/price-log");
  const { closeTry, dayToScore, lastChecked, noteTry, readScored, saveScored, scoredDays, scoreLeague } = await import("@/lib/server/scorebook");
  const { sendAlarm, sendCheck, alarmWaits } = await import("@/lib/server/alerts");

  // Every look of the evening, as the desk saves them: the prices, and moments later the rest.
  for (let m = 100; m > -120; m -= 2) {
    const now = TIP - m * MIN;
    keepLines("NBA", eveningAt(m), now);
    keepApps("NBA", { at: iso(now), lines: appLinesAt(now) }, false, now + 40);
    await keepRules(RULES_THEN, now + 900);
  }
  // A league that isn't on that night, and one that stopped answering.
  keepLines("NHL", { feed: undefined, board: undefined }, TIP);
  await logSaved();
  const files = (await Promise.all((await logDays()).map(logOf))).flat();

  /** The desk's own record of the night, with one result the box score won't have. */
  const noted = (player: string, more: object) => ({ id: player, league: "NBA", player, team: "BOS", opponent: "NYK", stat: "Points", line: 20.5, side: "over", startsAt: iso(TIP), chance: 0.6, at: iso(TIP - 50 * MIN), ...more });
  fs.writeFileSync(path.join(dir, "pregame.json"), JSON.stringify([{ day: DAY, picks: [noted("Left Behind", { result: "hit", actual: 25 }), noted("Steady Edge", { stat: "Rebounds", line: 7.5, side: "under", result: "miss", actual: 8 })] }]));

  const morning = Date.parse("2026-12-26T09:00:00.000Z");
  const due = async (at: number) => dayToScore(at);
  const soon = await due(morning - MIN);
  const first = await due(morning);
  const early = (await scoreLeague("NBA", DAY, morning))!;
  const none = await scoreLeague("NHL", DAY, morning);
  await saveScored(DAY, [early.scored], early.waiting, [], morning);
  const askedEarly = asked;
  asked = [];
  const [again, later, notYet] = [await due(morning + HOUR), await due(morning + 3 * HOUR), await lastChecked(morning + HOUR)];

  lateOver = true;
  const got = (await scoreLeague("NBA", DAY, morning + 3 * HOUR))!;
  keepScores("NBA", DAY, got.lines, got.spare);
  await logSaved();
  const saved = await saveScored(DAY, [got.scored], got.waiting, [], morning + 3 * HOUR);
  const scores = (await logOf(DAY)).filter((f) => f.kind === "scores");
  const kept = await readLog<{ lines: unknown[] }>(scores[0]!.path);

  // A few looks for the tests, and what they say when a price in them isn't what it was.
  const { evenings, keepEvening, sayAgain } = await import("@/lib/server/evenings");
  const enough = [await keepEvening("NBA", DAY, got.lines), await keepEvening("NHL", DAY, [])];
  const [name] = await evenings();
  const copies = fs.readdirSync(path.join(dir, "evenings", name!)).map((f) => f.replace(/^.*_|\.json.*$/g, "")).sort();
  const same = await sayAgain(name!);
  // Going over the night again leaves what the desk should say of it alone.
  const saidFile = path.join(dir, "evenings", name!, "said.json");
  const rightly = fs.readFileSync(saidFile, "utf8");
  fs.writeFileSync(saidFile, "[]");
  await keepEvening("NBA", DAY, got.lines);
  const untouched = fs.readFileSync(saidFile, "utf8") === "[]";
  fs.writeFileSync(saidFile, rightly);
  const said = path.join(dir, "evenings", name!, "said.json");
  fs.writeFileSync(said, fs.readFileSync(said, "utf8").replace("Steady Edge under", "Steady Edge over"));
  const other = await sayAgain(name!);
  const evening0 = { enough, name, copies, looks: same.now.slice(0, -1).map((l) => l[0]!.slice(11, 16)), near: same.now[0]!.slice(1), same: JSON.stringify(same.was) === JSON.stringify(same.now), other: JSON.stringify(other.was) === JSON.stringify(other.now) };

  // The phone: off, then on. Night-time, then nine in the morning.
  const wrong = saved.findings;
  await sendCheck(DAY, wrong, morning + 8 * HOUR);
  const off = sent.length;
  fs.writeFileSync(path.join(dir, "alerts-setting.json"), JSON.stringify({ on: true, topic: "pretend" }));
  await sendCheck(DAY, wrong, morning);
  const night = sent.length;
  await sendCheck(DAY, wrong, morning + 8 * HOUR);
  await sendCheck(DAY, wrong, morning + 9 * HOUR);
  const evening = TIP + 24 * HOUR;
  const silence = { league: "NBA", last: evening - 20 * MIN, start: evening + HOUR };
  const reads = new Map([["NBA", silence.last]]);
  const waits = [await alarmWaits([], reads, evening), await alarmWaits([silence], reads, evening)];
  await sendAlarm([silence], reads, evening);
  await sendAlarm([silence], reads, evening + MIN);
  await sendAlarm([], new Map([["NBA", evening + 2 * MIN]]), evening + 3 * MIN);

  // Another night, whose last try ends without a word: nothing's said of it while it runs, and a fault once it's over.
  const OTHER = "2026-12-24";
  for (let i = 0; i < 4; i += 1) await noteTry(OTHER, morning - 24 * HOUR);
  const running = await lastChecked(morning - 23 * HOUR);
  await closeTry(OTHER);
  const died = [running, (await lastChecked(morning - 23 * HOUR))?.findings.map((f) => [f.level, f.text])];
  await closeTry(DAY);
  const stands = (await readScored(DAY))?.findings.length === saved.findings.length;

  // Prices that can't be saved: a file where the day's folder should go.
  fs.writeFileSync(path.join(dir, "prices", "2027-01-05"), "");
  const full = Date.parse("2027-01-05T18:00:00.000Z");
  for (const m of [0, 2]) keepApps("NBA", { at: iso(full), lines: [] }, false, full + m * MIN);
  await logSaved();
  const trouble = logTrouble()?.at;
  keepApps("NBA", { at: iso(full), lines: [] }, false, TIP);
  await logSaved();
  const lost = [trouble, logTrouble()];

  const brief = ({ scored }: typeof got) => ({ looks: scored.looks, lines: scored.lines, left: scored.left, picks: scored.picks.rules!.map((p) => [p.player, p.side, p.line, Math.round((TIP - Date.parse(p.at)) / MIN), p.chance, p.result]) });
  console.log(
    JSON.stringify({
      files: Object.fromEntries(["lines", "apps", "rules"].map((k) => [k, files.filter((f) => f.kind === k).length])),
      due: { soon, first, again, later, after: await due(morning + 7 * HOUR) },
      none,
      early: { ...brief(early), waiting: early.waiting, asked: askedEarly },
      got: { ...brief(got), waiting: got.waiting, asked },
      kept: kept.lines.length,
      evening: { ...evening0, untouched },
      died,
      stands,
      lost,
      notYet,
      checked: (await lastChecked(morning + 4 * HOUR))?.day,
      days: (await scoredDays()).map((d) => [d.day, d.done, Object.keys(d.leagues)]),
      findings: saved.findings.map((f) => [f.id, f.level]),
      phone: { off, night, waits, sent },
    }),
  );
}

void main();
