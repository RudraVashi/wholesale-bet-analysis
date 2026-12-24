/**
 * What's read again for someone who opens a page: the other apps' lines, and the games of the best picks (see
 * lib/server/look-again). With a pretend PropLine, a pretend clock and an empty folder. Nothing goes out. Prints what was
 * asked for and what came of it, for app-lines.test.ts.
 *
 *   node --conditions=react-server --import tsx src/lib/server/app-lines.pretend.ts <folder>
 */
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(process.argv[2]!);
// What a desk keeps for itself goes there as well.
process.chdir(dir);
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
/** PrizePicks' own. */
let theirs = 20.5;
let down = false;
/** A whole league takes it too long, and one game doesn't. */
let slow = false;
/** Holds a whole answer back: it was put together before. */
let hold: Promise<void> | null = null;
let asked: string[] = [];
/** Requests for a league with everything on it: under way now, and the most there were at once. */
let big = 0;
let most = 0;

function answer(url: URL): string {
  const nba = url.pathname.includes("basketball_nba");
  const [books, stats] = ["bookmakers", "markets"].map((name) => url.searchParams.get(name)!.split(",")) as [string[], string[]];
  const [home, away] = nba ? ["Oklahoma City Thunder", "Miami Heat"] : ["Tampa Bay Lightning", "Boston Bruins"];
  const market = (name: string, point: number, extra: object = {}) =>
    [
      { key: nba ? "player_points" : "player_shots_on_goal", last_update: iso(clock), outcomes: ["Over", "Under"].map((side) => ({ name: side, description: name, point, price: -110, player_id: "1", player_team: home, last_seen_at: iso(clock), ...extra })) },
    ].filter((m) => stats.includes(m.key));
  const [name, called, line] = nba ? ["Luguentz Dort", "Lu Dort", 20.5] : (["Nikita K", "Nikita K", 2.5] as const);
  const all = [
    ...["draftkings", "fanduel", "betmgm", "pinnacle"].map((key) => ({ key, markets: market(name, line) })),
    { key: "prizepicks", markets: market(name, nba ? theirs : line, { price: 100, dfs_odds_type: "standard", book_outcome_id: "pp" }) },
    { key: "underdog", markets: market(called, nba ? number : line, { price: -122, payout_multiplier: 1 }) },
  ];
  const game = { id: "g", home_team: home, away_team: away, commence_time: iso(TIP), bookmakers: all.filter((b) => books.includes(b.key)) };
  return JSON.stringify(url.pathname.includes("/events/") ? game : [game]);
}

globalThis.fetch = (async (input: string | URL) => {
  const url = new URL(String(input));
  // PrizePicks' free list has nothing on it, and nobody else answers.
  if (!url.hostname.includes("prop-line")) return new Response(url.pathname.includes("board.json") ? '{"rows":[]}' : "{}", { status: url.pathname.includes("board.json") ? 200 : 503 });
  const [, sport, event] = /\/sports\/(\w+)\/(?:events\/(\w+)\/)?odds$/.exec(url.pathname)!;
  const whole = !event && url.searchParams.get("bookmakers")!.includes("draftkings");
  asked.push(`${event ? `game ${event}` : whole ? "everything" : "the apps"}, ${sport}`);
  if (down) return new Response("{}", { status: 503 });
  const body = answer(url);
  if (whole) {
    most = Math.max(most, ++big);
    await Promise.all([hold, new Promise((r) => setImmediate(r))]);
    big -= 1;
    if (slow) return new Response("{}", { status: 504 });
  }
  return new Response(body, { headers: { "x-daily-limit": "1000", "x-daily-used": "100", "x-daily-reset": String((START + 30 * MIN) / 1000) } });
}) as typeof fetch;

async function main() {
  const { propLineOn, refreshAppLines, refreshPropLine } = await import("@/lib/server/propline");
  const { appLinesAgain, appsSeen } = await import("@/lib/server/apps");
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
  const early = refreshPropLine(starts, {});
  while (asked.length < 2) await new Promise((r) => setImmediate(r));
  number = 15.5;
  await step("meanwhile", 260, () => refreshAppLines(["NBA"]));
  await step("late", 262, async () => {
    let_go();
    return early;
  });
  hold = null;

  // Before anything's been judged it's every league, then those with something worth looking at.
  await step("opened", 320, appLinesAgain);
  const seen = await appsSeen(await extraIndex(clock), {}, clock);
  out.picks = seen!.picks.map((p) => [p.league, p.player, p.as, p.side, p.line]);
  await step("back", 380, appLinesAgain);

  // PrizePicks puts up a good number. By the time someone opens a page it has another one.
  const { getCheatSheets } = await import("@/lib/server/cheat-sheet");
  const { pricesDue } = await import("@/lib/server/judge");
  const { lookAgain } = await import("@/lib/server/look-again");
  const page = async (name: string, at: number, before: () => Promise<unknown> = lookAgain) => {
    await step(name, at, before);
    const answer = await getCheatSheets();
    await pricesDue(answer);
    const row = answer.sheets.flatMap((s) => s.rows).find((r) => r.league === "NBA")!;
    out[name] = { ...(out[name] as object), page: [row.line, ...[row.seenAt, row.pricesAsOf].map((t) => (Date.parse(t!) - START) / 1000)] };
  };
  theirs = 17.5;
  await page("good", 500, () => refreshPropLine(starts, { manual: true }));
  theirs = 20.5;
  await page("moved", 560);
  await page("reloaded", 570);
  // Nothing's good on it anymore, so its game isn't worth a request of its own.
  await page("nothing", 640);

  // A whole read begins while there's a good number up. It's changed, and seen by someone who opens a page, before that's in.
  theirs = 17.5;
  await step("goodAgain", 900, () => refreshPropLine(starts, { manual: true }));
  hold = new Promise((r) => (let_go = r));
  clock = START + 1000_000;
  asked = [];
  const whole = refreshPropLine(starts, { manual: true });
  while (asked.length < 2) await new Promise((r) => setImmediate(r));
  theirs = 19.5;
  await page("before", 1005);
  await page("after", 1010, async () => {
    let_go();
    return whole;
  });
  hold = null;

  // PropLine doesn't answer: the page shows what was read before, with its time.
  theirs = 17.5;
  await step("goodOnceMore", 1300, () => refreshPropLine(starts, { manual: true }));
  down = true;
  await page("noAnswer", 1360);
  down = false;

  // Whole leagues don't get through anymore, and single games do.
  slow = true;
  theirs = 20.5;
  await page("outage", 1500, () => refreshPropLine(starts, { manual: true }));
  theirs = 18.5;
  await page("stillOut", 1900, () => refreshPropLine(starts, { manual: true }));
  out.on = await propLineOn(clock);
  slow = false;
  await page("over", 2000, () => refreshPropLine(starts, { manual: true }));
  out.most = most;

  // Every read is in the price log: what the last file of each kind says is what's saved.
  const { logDays, logOf, logSaved, logTrouble, pruneLog, readLog } = await import("@/lib/server/price-log");
  const { packApps, unpackApps, unpackLines } = await import("@/lib/price-log");
  await logSaved();
  const [day] = await logDays();
  const files = await logOf(day!);
  const last = (kind: string) => files.findLast((f) => f.kind === kind && f.league === "NBA")!;
  const [prices, theirLines] = [unpackLines(await readLog(last("lines").path)), unpackApps(await readLog(last("apps").path))];
  const apps = load("books-propline-apps").NBA;
  out.log = {
    days: await logDays(),
    trouble: logTrouble(),
    reads: files.filter((f) => f.kind === "lines" && f.league === "NBA").length,
    rules: files.filter((f) => f.kind === "rules").length,
    spare: files.filter((f) => f.spare).length,
    at: files.every((f, i) => i === 0 || files[i - 1]!.at <= f.at),
    prices: JSON.stringify(prices.feed!.props) === JSON.stringify(load("books-propline-feeds").find((f: { league: string }) => f.league === "NBA").props),
    board: JSON.stringify(prices.board!.offers.map((o) => [o.player, o.line, o.at])) === JSON.stringify(load("books-propline-board").NBA.offers.map((o: { player: string; line: number; at?: string }) => [o.player, o.line, o.at])),
    apps: JSON.stringify(theirLines) === JSON.stringify(unpackApps(packApps("NBA", apps, iso(clock)))),
  };
  // The spare's prices go after 85 days, PropLine's after 400.
  const { keepApps } = await import("@/lib/server/price-log");
  const old = (days: number) => clock - days * 86_400_000;
  for (const [days, spare] of [[84, true], [86, true], [86, false], [401, false]] as const) keepApps("NBA", apps, spare, old(days));
  await logSaved();
  out.pruned = [await pruneLog(), (await logDays()).map((d) => Math.round((Date.parse(day!) - Date.parse(d)) / 86_400_000))];
  console.log(JSON.stringify(out));
}

void main();
