import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { it } from "node:test";
import { promisify } from "node:util";

/**
 * If this fails, a change has altered what the desk says of real prices. The picking rules are locked (see LOCK in
 * lib/ideas). If the change fixes something broken, look at what's different below, and when it's right run
 * `npm run replay -- --accept`. If it's meant to pick better, write it down as an idea instead.
 */
it("says of real evenings what it said then", async (t) => {
  const { stdout } = await promisify(execFile)(process.execPath, ["--conditions=react-server", "--import", "tsx", "scripts/replay.ts", "--evenings", "--json"], { maxBuffer: 32 * 1024 * 1024 });
  const said = JSON.parse(stdout) as { name: string; was: string[][] | null; now: string[][] }[];
  if (!said.length) return t.skip("no evenings are kept here");
  for (const { name, was, now } of said) assert.deepEqual(now, was, name);
});
