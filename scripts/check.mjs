// Everything that has to hold before a change goes anywhere: npm run check
//
// Types, lint, every test and a look for private things, all at the same time: about a minute. The tests go over a few
// real evenings too, kept on this PC (see src/lib/server/evenings.ts). A commit that passed isn't checked again by ship.

import { mkdirSync, readdirSync } from "node:fs";
import { availableParallelism } from "node:os";
import path from "node:path";
import { git, root, run, writeJson } from "./lib.mjs";

const saved = path.join(root, "node_modules", ".cache", "desk");
mkdirSync(saved, { recursive: true });
const bin = (...at) => path.join(root, "node_modules", ...at);
const node = (...args) => run(process.execPath, args);
const tests = ["scripts", "src"].flatMap((folder) =>
  readdirSync(path.join(root, folder), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.test\.(ts|mjs)$/.test(f))
    .map((f) => path.join(folder, f)),
);

/** What's being checked. Null with anything not committed: only a commit can be known by name. */
const commit = () => (git(root, "status", "--porcelain") ? null : git(root, "rev-parse", "HEAD^{tree}"));
const from = commit();

const lint = (name, ...folders) => node(bin("eslint", "bin", "eslint.js"), ...folders, "--cache", "--cache-location", path.join(saved, `eslint-${name}`));
/** Each one's name, what runs it, and the lines worth showing when it fails. */
const parts = [
  ["Types", node(bin("typescript", "bin", "tsc"), "--noEmit", "--incremental", "--tsBuildInfoFile", path.join(saved, "types.json")), (out) => out],
  ["Lint, the logic", lint("lib", "src/lib", "scripts"), (out) => out],
  ["Lint, the pages", lint("pages", "src/app", "src/components"), (out) => out],
  [`Tests, ${tests.length} files`, node(bin("tsx", "dist", "cli.mjs"), "--test", `--test-concurrency=${Math.max(2, Math.floor(availableParallelism() / 2) - 1)}`, "--test-reporter=tap", ...tests), failedTests],
  ["Nothing private", node(path.join("scripts", "private.mjs")), (out) => out],
];

/** The tests that failed, with why. */
function failedTests(out) {
  const lines = out.split("\n");
  return lines.flatMap((line, i) => (/^\s*not ok/.test(line) ? lines.slice(i, i + 30).filter((l) => !/^\s*(---|duration_ms|type:|stack:|at |node:)/.test(l)) : [])).join("\n");
}

let failed = 0;
for (const [name, going, why] of parts) {
  const { code, out, seconds } = await going;
  const passed = /^# pass (\d+)/m.exec(out)?.[1];
  const skipped = Number(/^# skipped (\d+)/m.exec(out)?.[1] ?? 0);
  console.log(`${code ? "FAILED" : "ok    "}  ${name}${passed ? `: ${passed} passed${skipped ? `, ${skipped} skipped` : ""}` : ""} (${seconds}s)`);
  if (code) {
    failed += 1;
    console.log(why(out).trim().split("\n").slice(0, 80).join("\n"));
  }
}
if (failed) process.exit(1);
// One that came in meanwhile hasn't been looked at from the start.
if (from && from === commit()) writeJson(path.join(saved, "checked.json"), { tree: from, at: new Date().toISOString() });
console.log("All of it passed.");
