// The desk with changes you're making, on a copy of what it has saved: npm run try
//
//   npm run try                  no keys: it can't spend, send or ask for prices
//   npm run try -- --live        with PropLine's key, so prices keep coming in (its requests count for the day)
//   npm run try -- --empty       with nothing saved, as on a new PC
//
// http://127.0.0.1:43141, open on this PC only. Pages change as you save a file. The slip, bets and settings in it are
// its own and gone the next time, so everything can be tapped. It isn't the place to measure speed: a build is faster.

import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { envLocal, nextBin, root, withoutKeys } from "./lib.mjs";

const args = new Set(process.argv.slice(2));
const port = process.env.PORT || "43141";
const keys = envLocal();
const from = path.resolve(root, keys.DESK_SHARED_DIR || ".cache");
const at = path.join(tmpdir(), "edge-desk-try");

/** Prices, picks and what became of them. Not the alerts, so nothing goes to a phone, nor anyone's slip, bets or allowances. */
const COPIED = /^(books-(propline|parlay|feeds|state|learned|oddspapi-markets)|fullboard|pregame|shown|cheat-|espn-|scored-|track-|readings)/;
const NOT = /alert|sync|usage|\.lock|\.tmp/;

rmSync(path.join(at, ".cache"), { recursive: true, force: true });
mkdirSync(path.join(at, ".cache"), { recursive: true });
let copied = 0;
if (!args.has("--empty")) {
  // What each desk keeps for itself first, then what the two share.
  for (const folder of new Set([path.join(root, ".cache"), from])) {
    for (const f of readdirSync(folder, { withFileTypes: true })) {
      if (!f.isFile() || !COPIED.test(f.name) || NOT.test(f.name)) continue;
      copyFileSync(path.join(folder, f.name), path.join(at, ".cache", f.name));
      copied += 1;
    }
  }
}
const size = readdirSync(path.join(at, ".cache")).reduce((n, f) => n + statSync(path.join(at, ".cache", f)).size, 0);
console.log(`A copy of ${copied} saved files (${Math.round(size / 1e6)} MB), ${args.has("--live") ? "with PropLine's key only" : "no keys"}: http://127.0.0.1:${port}`);

const env = { ...withoutKeys(), DESK_BUILD_DIR: ".next-try", ...(args.has("--live") ? { PROPLINE_API_KEY: keys.PROPLINE_API_KEY ?? "" } : {}) };
const child = spawn(process.execPath, [nextBin, "dev", root, "--turbopack", "-p", port, "-H", "127.0.0.1"], { cwd: at, env, stdio: "inherit" });
child.once("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
