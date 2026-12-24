import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { it } from "node:test";
import { promisify } from "node:util";

interface Brief {
  looks: number;
  lines: number;
  left: Record<string, number>;
  picks: unknown[];
  waiting: number;
  asked: string[];
}
interface Out {
  files: Record<string, number>;
  due: Record<"soon" | "first" | "again" | "later" | "after", string | null>;
  none: unknown;
  early: Brief;
  got: Brief;
  kept: number;
  evening: { enough: boolean[]; name: string; copies: string[]; looks: string[]; near: string[]; same: boolean; other: boolean; untouched: boolean };
  died: unknown[];
  stands: boolean;
  lost: unknown[];
  notYet: unknown;
  checked: string;
  days: unknown[];
  findings: [string, string][];
  phone: { off: number; night: number; waits: boolean[]; sent: { title: string; priority: number }[] };
}

it("goes over a night from the prices it saved, the morning after", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "desk-scorebook-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  const { stdout } = await promisify(execFile)(process.execPath, ["--conditions=react-server", "--import", "tsx", "src/lib/server/scorebook.pretend.ts", dir]);
  const o = JSON.parse(stdout) as Out;
  const day = "2026-12-25";

  assert.deepEqual(o.files, { lines: 111, apps: 110, rules: 1 }, "one file a read, and the rules only once: they never changed");
  // From the disk, it comes out as it did straight from the prices (see lib/scorebook.test).
  assert.deepEqual(o.got.picks, [
    ["Steady Edge", "under", 7.5, 100, 0.5923, "miss"],
    ["Left Behind", "over", 20.5, 58, 0.617, "hit"],
    ["Late Game", "over", 24.5, -2, 0.5866, "hit"],
  ]);
  assert.deepEqual([o.got.looks, o.got.lines, o.kept, o.got.left], [110, 9, 9, { "player out": 1 }]);
  assert.equal(o.none, null, "a league with nothing on isn't a night");

  // At four in the morning, US Eastern. A game that isn't over is waited for, and the ones that are aren't read again.
  assert.deepEqual(o.due, { soon: null, first: day, again: null, later: day, after: null });
  assert.deepEqual([o.early.waiting, o.early.asked], [1, ["games of 20261225", "game 1"]]);
  assert.deepEqual([o.got.waiting, o.got.asked], [0, ["games of 20261225", "game 2"]]);
  assert.deepEqual([o.notYet, o.checked, o.days], [null, day, [["2026-12-24", false, []], [day, true, ["NBA"]]]]);

  // Five looks before the busiest start, six minutes apart, kept for the tests.
  const { near, ...evening } = o.evening;
  assert.deepEqual(evening, { enough: [true, false], name: `${day}-NBA`, copies: [...Array(5).fill("apps"), ...Array(5).fill("lines"), "rules", "said"], looks: ["23:34", "23:40", "23:46", "23:52", "23:58"], same: true, other: false, untouched: true });
  assert.ok(near.some((l) => /^Steady Edge under 7\.5 Rebounds: 0\.59\d\d, check$/.test(l)), near.join("\n"));

  assert.deepEqual(o.died, [null, [["wrong", "Part of the night couldn't be gone over: it stopped before it was done."]]]);
  assert.equal(o.stands, true, "a try that did save something is left alone");
  assert.deepEqual(o.lost, ["2027-01-05T18:00:00.000Z", null], "since the first one that couldn't be saved, until one can");

  // The desk's record had 25 points where the box score has 24.
  assert.deepEqual(o.findings, [["prices", "fine"], ["again", "fine"], ["sides", "fine"], ["results", "wrong"], ["scored", "fine"]]);
  assert.deepEqual([o.phone.off, o.phone.night, o.phone.waits], [0, 0, [false, true]], "nothing with alerts off, and nothing at night");
  assert.deepEqual(o.phone.sent, [
    { title: "The desk found a fault in itself", priority: 3 },
    { title: "Prices have stopped", priority: 4 },
    { title: "Prices are back", priority: 4 },
  ]);
});
