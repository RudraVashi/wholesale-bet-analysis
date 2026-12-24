import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { describe, it } from "node:test";
import { promisify } from "node:util";

/** What a pretend evening came to (see extra-books.evening.ts). Server code only loads under Next's own condition, so each runs by itself. */
interface Evening {
  boards: number;
  /** Games on a board just read, those with a sportsbook price that still counted, and those with Pinnacle's. */
  onBoard: number;
  priced: number;
  pinnacle: number;
  /** Times something was still due right after a read. */
  stillDue: number;
  /** OddsPapi requests within half a second of the one before. */
  tooSoon: number;
  counts: { units: number; requests: number };
  desk: { units: number; requests: number };
  known: string[];
  asked: { at: string; what: string }[];
}

const evening = async (how = ""): Promise<Evening> => {
  const { stdout } = await promisify(execFile)(process.execPath, ["--conditions=react-server", "--import", "tsx", "src/lib/server/extra-books.evening.ts", how]);
  return JSON.parse(stdout) as Evening;
};

/** Holds for every evening. */
function sound(e: Evening) {
  assert.ok(e.boards >= 3, `${e.boards} boards`);
  assert.equal(e.priced, e.onBoard, "every game on a board just read has a sportsbook price that counts");
  assert.equal(e.stillDue, 0);
  assert.equal(e.tooSoon, 0);
  assert.deepEqual(e.desk, e.counts, "the desk counts what the sources count");
  assert.ok(!e.known.includes("n-called-off"));
}
const minutes = (at: string) => Number(at.slice(0, 2)) * 60 + Number(at.slice(3));

describe("reading the sportsbooks and PrizePicks' board through an evening", { concurrency: true }, () => {
  it("reads each game's prices and Pinnacle's with the board", async () => {
    const e = await evening();
    sound(e);
    assert.equal(e.pinnacle, e.onBoard);
    for (const [i, a] of e.asked.entries()) if (a.what === "board") assert.ok(e.asked.slice(i).some((b) => b.at === a.at && b.what === "pinnacle"), `Pinnacle after the board of ${a.at}`);
    // A game the sportsbooks listed later is found, and one they list without prices is read again until it has some.
    assert.ok(e.asked.some((a) => /^sgo league .*n-late-listed/.test(a.what)));
    assert.ok(e.asked.some((a) => a.at > "18:00" && /^sgo games .*h-late-prices/.test(a.what)));
  });

  it("waits after a failure, and for as long as it's told to", async () => {
    const e = await evening();
    const wait = (after: string) => {
      const i = e.asked.findIndex((a) => a.what === after);
      const next = e.asked.slice(i + 1).find((a) => a.what.startsWith("sgo"));
      assert.ok(i >= 0 && next, after);
      return minutes(next.at) - minutes(e.asked[i]!.at);
    };
    assert.equal(wait("sgo fails"), 10);
    assert.ok(wait("sgo slow down") >= 20);
  });

  it("holds up with a page open all day", async () => {
    sound(await evening("page"));
  });

  it("starts from nothing: the list of markets, the board, then Pinnacle", async () => {
    const e = await evening("fresh");
    sound(e);
    const papi = e.asked.filter((a) => !a.what.startsWith("sgo")).map((a) => a.what);
    assert.deepEqual(papi.slice(0, 3), ["list", "board", "pinnacle"]);
    assert.equal(papi.filter((w) => w === "list").length, 1);
  });

  it("reads PropLine every couple of minutes near the games, and only asks the others where the books opened", async () => {
    const e = await evening("live");
    assert.ok(e.boards > 90, `${e.boards} boards`);
    assert.ok(e.onBoard > 250, String(e.onBoard));
    assert.equal(e.priced, e.onBoard);
    const nba = e.asked.filter((a) => a.what === "propline NBA" && a.at >= "17:20" && a.at < "20:00").map((a) => minutes(a.at));
    assert.ok(nba.length === 80 && nba.slice(1).every((m, i) => m - nba[i]! === 2), "every 2 minutes from 100 minutes before the first game");
    assert.deepEqual([...new Set(e.asked.filter((a) => !a.what.startsWith("propline")).map((a) => a.what.split(" ").slice(0, 2).join(" ")))], ["sgo league"]);
    // Each game's opening prices once.
    const opened = e.asked.flatMap((a) => (a.what.startsWith("sgo league") ? a.what.split(" ").slice(2) : []));
    assert.ok(opened.length < 20, opened.join(" "));
    assert.equal(e.counts.requests, 0);
  });

  it("goes back to the others when PropLine stops answering, and on with it once it does", async () => {
    const e = await evening("live-down");
    const first = (what: string, from: string) => e.asked.find((a) => a.at >= from && a.what.startsWith(what))?.at;
    assert.equal(first("propline fails", "18:00"), "18:00");
    // It gets five minutes to come back first. What it said until then still counts.
    assert.equal(first("sgo", "17:00"), "18:06");
    // SportsGameOdds' first answer fails too, and it's asked again 5 minutes later.
    assert.equal(first("sgo games", "17:00"), "18:12");
    // The first games' board, 50 minutes before them.
    assert.equal(first("board", "17:00"), "18:10");
    assert.equal(first("propline NBA", "18:00"), "18:40", "an answer that broke off isn't one");
    assert.equal(e.asked.filter((a) => a.at > "18:42" && /^board|^pinnacle|^sgo games/.test(a.what)).length, 0);
    assert.equal(e.priced, e.onBoard);
  });

  it("has the spare fill in for the leagues PropLine can't read, a game at a time", async () => {
    const e = await evening("live-spare");
    const spare = e.asked.filter((a) => a.what.startsWith("parlay"));
    const games = (at: string) => spare.filter((a) => a.at === at && a.what.startsWith("parlay game")).map((a) => a.what.slice(12)).join(" ");
    // Its lists of games once PropLine has had five minutes to come back. What that said last counts for ten.
    assert.deepEqual(spare.slice(0, 2).map((a) => `${a.at} ${a.what}`), ["18:06 parlay NBA", "18:06 parlay NHL"]);
    assert.equal(games("18:06"), "");
    assert.equal(games("18:08"), "n1 n2 n3 n4 n-late-listed h1 h2 h3");
    assert.equal(games("18:18"), "n1 n2 n3 n4 n-late-listed h1 h2 h3");
    // The NHL is back at 6:20. The 8 PM game comes within 100 minutes then, and the one at 10:30 isn't due yet.
    assert.equal(games("18:20"), "n-eight");
    assert.equal(games("18:28"), "n1 n2 n3 n4 n-late-listed");
    assert.equal(games("18:30"), "n-eight");
    assert.equal(e.asked.find((a) => a.at >= "18:00" && a.what === "propline NHL")?.at, "18:20");
    // The spare goes first, so the look that finds PropLine back at 6:40 still asked it for the game that was due.
    assert.equal(e.asked.find((a) => a.at >= "18:00" && a.what === "propline NBA")?.at, "18:40");
    assert.equal(spare.filter((a) => a.at > "18:40").length, 0);
    // The NBA needs nobody else meanwhile, and neither does PrizePicks' board. The NHL has SportsGameOdds as well.
    const others = e.asked.filter((a) => a.at > "18:00" && !/^propline|^parlay|^sgo league/.test(a.what)).map((a) => a.what);
    assert.ok(others.every((w) => w.startsWith("sgo") && !/ n/.test(w)), others.join("; "));
    assert.equal(e.priced, e.onBoard);
  });

  it("asks for less at once when a league takes PropLine too long", async () => {
    const e = await evening("live-slow");
    const nba = e.asked.filter((a) => /^propline (NBA|too slow)/.test(a.what));
    const during = (from: string, to: string) => nba.filter((a) => a.at >= from && a.at < to).map((a) => a.what.slice(9));
    // The one that took too long, and the same league in two halves right away. From then on in halves, and in four once the first of those does too.
    assert.deepEqual(during("18:00", "18:02"), ["too slow", "NBA", "NBA"]);
    assert.deepEqual(during("18:02", "18:04"), ["NBA", "NBA"]);
    assert.deepEqual(during("18:30", "18:32"), ["too slow", "NBA", "NBA", "NBA", "NBA"]);
    assert.deepEqual(during("18:32", "18:34"), ["NBA", "NBA", "NBA", "NBA"]);
    assert.equal(nba.filter((a) => a.what.endsWith("slow")).length, 2);
    // No read was missed, and the others weren't needed.
    const at = [...new Set(nba.filter((a) => a.at >= "17:20" && a.at < "20:00").map((a) => minutes(a.at)))];
    assert.ok(at.length === 80 && at.slice(1).every((m, i) => m - at[i]! === 2));
    assert.equal(e.asked.filter((a) => a.at > "17:00" && /^board|^pinnacle|^sgo games/.test(a.what)).length, 0);
    assert.equal(e.priced, e.onBoard);
  });

  it("keeps some of PropLine's requests back, and leaves the rest of the day to the others", async () => {
    const e = await evening("live-short");
    const used = (from: string, to: string) => e.asked.filter((a) => a.what.startsWith("propline") && a.at >= from && a.at < to).length;
    // 945 of 1,000 are gone in the morning and 40 are kept: 15 until 7 PM, when there are more. The last two are asked for together.
    assert.ok(used("10:00", "19:00") <= 16, String(used("10:00", "19:00")));
    assert.ok(used("19:00", "20:00") >= 50, String(used("19:00", "20:00")));
    assert.equal(e.asked.filter((a) => a.at > "19:02" && /^board|^pinnacle/.test(a.what)).length, 0);
    assert.equal(e.priced, e.onBoard);
  });

  it("reads the list of markets again when the board doesn't fit it", async () => {
    const e = await evening("outdated");
    sound(e);
    const papi = e.asked.filter((a) => !a.what.startsWith("sgo")).map((a) => a.what);
    assert.deepEqual(papi.slice(0, 4), ["board", "list", "board", "pinnacle"]);
  });
});
