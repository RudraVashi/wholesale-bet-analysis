import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { promisify } from "node:util";

interface Step {
  got: unknown;
  asked: string[];
  /** Each league's lines: seconds after the start they were read, then who and what. */
  lines: Record<string, [number, ...string[]]>;
}
/** What a page then has for the player: PrizePicks' number, and the seconds it and the prices are from. */
type Opened = Step & { page: [number, number, number] };

it("reads the other apps' lines and the best picks' games again for someone who opens a page", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "desk-app-lines-"));
  // Windows only lets go of a folder once every program that was started in it has ended.
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  const { stdout } = await promisify(execFile)(process.execPath, ["--conditions=react-server", "--import", "tsx", "src/lib/server/app-lines.pretend.ts", dir]);
  const o = JSON.parse(stdout) as Record<"everything" | "tooSoon" | "again" | "twice" | "down" | "meanwhile" | "late" | "opened" | "back", Step> &
    Record<"good" | "moved" | "reloaded" | "nothing" | "before" | "after" | "noAnswer" | "outage" | "stillOut" | "over", Opened> & { untouched: boolean; picks: unknown[]; on: boolean; most: number; log: Record<string, unknown>; pruned: unknown };
  const nba = "the apps, basketball_nba";
  const dort = (line: number) => `Luguentz Dort (Lu Dort) ${line}`;

  assert.deepEqual(o.everything.lines, { NBA: [0, dort(18.5)], NHL: [0, "Nikita K 2.5"] });
  assert.deepEqual([o.tooSoon.got, o.tooSoon.asked], [false, []], "what's this new isn't asked for again");
  // The number it has now, under the name it had, and the other league as it was.
  assert.deepEqual([o.again.got, o.again.asked], [true, [nba]]);
  assert.deepEqual(o.again.lines, { NBA: [60, dort(17.5)], NHL: [0, "Nikita K 2.5"] });
  assert.deepEqual([o.twice.got, o.twice.asked], [[true, true], [nba]]);
  assert.deepEqual([o.down.got, o.down.asked, o.down.lines], [false, [nba], o.twice.lines], "what was read before stands");
  assert.ok(o.untouched, "when everything is read next, and the sportsbooks' prices, don't change");

  assert.deepEqual(o.meanwhile.lines.NBA, [260, dort(15.5)]);
  assert.deepEqual(o.late.lines, { NBA: [260, dort(15.5)], NHL: [240, "Nikita K 2.5"] }, "a read that began earlier doesn't put older lines back");

  assert.deepEqual(o.opened.asked, [nba, "the apps, hockey_nhl"]);
  assert.deepEqual(o.picks, [["NBA", "Luguentz Dort", "Lu Dort", "over", 15.5]]);
  assert.deepEqual(o.back.asked, [nba]);

  // PrizePicks had a good number, and another one by the time the page was opened: that's the one on it, with prices to match.
  const game = "game g, basketball_nba";
  assert.deepEqual(o.good.page, [17.5, 500, 500]);
  assert.deepEqual([o.moved.asked.toSorted(), o.moved.page, o.moved.got], [[game, nba], [20.5, 560, 560], false]);
  assert.deepEqual([o.reloaded.asked, o.reloaded.page], [[], [20.5, 560, 560]], "not again right away");
  assert.deepEqual(o.nothing.asked, [nba], "with nothing good in it, its game isn't read by itself");
  assert.deepEqual(o.before.page, [19.5, 1005, 1005]);
  assert.deepEqual(o.after.page, [19.5, 1005, 1005], "a read of the whole league that began earlier doesn't put the older number back");
  assert.deepEqual([o.noAnswer.asked.toSorted(), o.noAnswer.page], [[game, nba], [17.5, 1300, 1300]], "what was read before stands, with its time");

  // Where whole leagues don't get through, their next games are read by themselves: after the first failure, then before trying again.
  const games = [game, "game g, hockey_nhl"];
  assert.deepEqual([o.outage.asked.slice(-2), o.outage.page, o.outage.got], [games, [20.5, 1500, 1500], true]);
  assert.deepEqual([o.stillOut.asked.slice(0, 2), o.stillOut.page], [games, [18.5, 1900, 1900]]);
  assert.equal(o.on, true, "it isn't given up on while games come through");
  assert.deepEqual([o.over.page, o.over.lines.NBA], [[18.5, 2000, 2000], [2000, dort(15.5)]]);
  assert.equal(o.most, 2, "it takes two requests this big at once, and no more");

  // One file for each read that came through. What else the chances hang on is kept by the check before games, not by a page.
  const { reads, rules, ...log } = o.log;
  assert.ok(Number(reads) >= 10 && Number(rules) === 0, JSON.stringify(o.log));
  assert.deepEqual(log, { days: ["2026-12-10"], trouble: null, spare: 0, at: true, prices: true, board: true, apps: true });
  assert.deepEqual(o.pruned, [2, [86, 84, 0]]);
});
