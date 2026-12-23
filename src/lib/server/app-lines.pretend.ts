/**
 * Reading only the other apps' lines (refreshAppLines), with a pretend PropLine, a pretend clock and a folder of its
 * own. Nothing goes out. Prints what was asked for and what came of it, for app-lines.test.ts.
 *
 *   node --conditions=react-server --import tsx src/lib/server/app-lines.pretend.ts
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-app-lines-"));
Object.assign(process.env, { DESK_SHARED_DIR: dir, PROPLINE_API_KEY: "pretend" });
const MIN = 60_000;
const START = Date.parse("2026-12-10T23:30:00.000Z");
const TIP = START + 90 * MIN;
let clock = START;
Date.now = () => clock;
const iso = (t: number) => new Date(t).toISOString();
const load = (name: string) => JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), "utf8"));

/** Underdog's number for the NBA player. The sportsbooks stay at 20.5, and at Underdog's own in the NHL. */
let number = 18.5;
let down = false;
/** Holds a whole answer back: it was put together before. */
let hold: Promise<void> | null = null;
let asked: string[] = [];

function answer(url: URL): string {
  const nba = url.pathname.includes("basketball_nba");
  const books = url.searchParams.get("bookmakers")!.split(",");
  const [home, away] = nba ? ["Oklahoma City Thunder", "Miami Heat"] : ["Tampa Bay Lightning", "Boston Bruins"];
  const market = (name: string, point: number, extra: object = {}) => [
    { key: nba ? "player_points" : "player_shots_on_goal", last_update: iso(clock), outcomes: ["Over", "Under"].map((side) => ({ name: side, description: name, point, price: -110, player_id: "1", player_team: home, last_seen_at: iso(clock), ...extra })) },
  ];
  const [name, theirs, line] = nba ? ["Luguentz Dort", "Lu Dort", 20.5] : (["Nikita K", "Nikita K", 2.5] as const);
  const all = [
    ...["draftkings", "fanduel", "betmgm", "pinnacle"].map((key) => ({ key, markets: market(name, line) })),
    { key: "prizepicks", markets: market(name, line, { price: 100, dfs_odds_type: "standard", book_outcome_id: "pp" }) },
    { key: "underdog", markets: market(theirs, nba ? number : line, { price: -122, payout_multiplier: 1 }) },
  ];
  return JSON.stringify([{ id: "g", home_team: home, away_team: away, commence_time: iso(TIP), bookmakers: all.filter((b) => books.includes(b.key)) }]);
}

globalThis.fetch = (async (input: string | URL) => {
  const url = new URL(String(input));
  const whole = url.searchParams.get("bookmakers")!.includes("draftkings");
  asked.push(`${whole ? "everything" : "the apps"}, ${url.pathname.split("/").at(-2)}`);
  if (down) return new Response("{}", { status: 503 });
  const body = answer(url);
  if (whole) await hold;
  return new Response(body, { headers: { "x-daily-limit": "1000", "x-daily-used": "100", "x-daily-reset": String((START + 30 * MIN) / 1000) } });
}) as typeof fetch;

async function main() {
  const { refreshAppLines, refreshPropLine } = await import("@/lib/server/propline");
  const { appsSeen, lookAgain } = await import("@/lib/server/apps");
  const { extraIndex } = await import("@/lib/server/extra-books");
  const starts = new Map([["NBA", [TIP]], ["NHL", [TIP]]]);
  const out: Record<string, unknown> = {};
  const lines = () => Object.fromEntries(Object.entries(load("books-propline-apps") as Record<string, { at: string; lines: { player: string; as?: string; line: number }[] }>).map(([league, { at, lines: all }]) => [league, [(Date.parse(at) - START) / 1000, ...all.map((l) => `${l.player}${l.as ? ` (${l.as})` : ""} ${l.line}`)]]));
  const step = async (name: string, at: number, run: () => Promise<unknown>) => {
    clock = START + at * 1000;
    asked = [];
    const got = await run();
    out[name] = { got: got ?? null, asked, lines: lines() };
  };

  await step("everything", 0, () => refreshPropLine(starts, {}));
  const before = [load("books-propline"), fs.readFileSync(path.join(dir, "books-propline-feeds.json"), "utf8")];
  number = 17.5;
  await step("tooSoon", 30, () => refreshAppLines(["NBA"]));
  await step("again", 60, () => refreshAppLines(["NBA"]));
  // Two pages at once: one read.
  await step("twice", 120, () => Promise.all([refreshAppLines(["NBA"]), refreshAppLines(["NBA"])]));
  number = 16.5;
  down = true;
  await step("down", 180, () => refreshAppLines(["NBA"]));
  down = false;
  out.untouched = JSON.stringify([load("books-propline"), fs.readFileSync(path.join(dir, "books-propline-feeds.json"), "utf8")]) === JSON.stringify(before);

  // A whole read begins, and Underdog moves before it's in.
  let let_go = () => {};
  hold = new Promise((r) => (let_go = r));
  clock = START + 240_000;
  asked = [];
  const slow = refreshPropLine(starts, {});
  while (asked.length < 2) await new Promise((r) => setImmediate(r));
  number = 15.5;
  await step("meanwhile", 260, () => refreshAppLines(["NBA"]));
  await step("late", 262, async () => {
    let_go();
    return slow;
  });
  hold = null;

  // Before anything's been judged it's every league, then those with something worth looking at.
  await step("opened", 320, lookAgain);
  const seen = await appsSeen(await extraIndex(clock), {}, clock);
  out.picks = seen!.picks.map((p) => [p.league, p.player, p.as, p.side, p.line]);
  await step("back", 380, lookAgain);
  console.log(JSON.stringify(out));
  fs.rmSync(dir, { recursive: true, force: true });
}

void main();
