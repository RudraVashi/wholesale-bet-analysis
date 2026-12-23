import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { it } from "node:test";
import { promisify } from "node:util";

interface Step {
  got: unknown;
  asked: string[];
  /** Each league's lines: seconds after the start they were read, then who and what. */
  lines: Record<string, [number, ...string[]]>;
}

it("reads only the other apps' lines again for someone who opens a page", async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ["--conditions=react-server", "--import", "tsx", "src/lib/server/app-lines.pretend.ts"]);
  const o = JSON.parse(stdout) as Record<"everything" | "tooSoon" | "again" | "twice" | "down" | "meanwhile" | "late" | "opened" | "back", Step> & { untouched: boolean; picks: unknown[] };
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
});
