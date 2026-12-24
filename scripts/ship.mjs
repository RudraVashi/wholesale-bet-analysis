// Puts what's committed here on the phone app: npm run ship
//
//   npm run ship                 checks, merges, builds, tries the build, changes over
//   npm run ship -- --back       puts the build before it back
//   npm run ship -- --push       also sends it to GitHub, after a look through every commit for private things
//
// The phone app runs from the folder around this one, on main. It keeps running while the new build is made next to its
// own, and is away for a few seconds at the end. If anything goes wrong on the way it isn't touched.

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { answers, buildId, freePort, git, otherBuild, PHONE_PORT, readJson, root, run, sleep, statusOf, withoutKeys, writeJson } from "./lib.mjs";

const args = new Set(process.argv.slice(2));
const outer = path.resolve(root, "..");
const [WANTED, LIVE] = ["phone-build.json", "phone-live.json"].map((f) => path.join(outer, ".cache", f));
const next = path.join("node_modules", "next", "dist", "bin", "next");
/** Pages that have to answer before a build is used. None of them asks any source for anything. */
const PAGES = ["/", "/good-picks", "/slip", "/ledger", "/track", "/settings", "/guide", "/api/scorebook"];

const from = Date.now();
const say = (what) => console.log(`${String(Math.round((Date.now() - from) / 1000)).padStart(4)}s  ${what}`);
const stop = (why, now = "The phone app is as it was.") => {
  console.log(`\nStopped: ${why}\n${now}`);
  process.exit(1);
};
const alive = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
const phoneUp = async () => (await statusOf(`http://127.0.0.1:${PHONE_PORT}/unlock`)) === 200;

const live = readJson(LIVE);
/** The build that isn't running: the one before it, or the place for the next one. */
const other = otherBuild(live?.dir ?? readJson(WANTED)?.dir);

/** Asks the phone app to change over, and waits until it has. */
async function changeOver(dir) {
  const id = buildId(dir, outer);
  const up = live && alive(live.pid) && (await phoneUp());
  writeJson(WANTED, { dir });
  if (!up) return say("The phone app isn't running. In the folder around this one: npm run phone -- --skip-build");
  for (const end = Date.now() + 150_000; Date.now() < end; await sleep(250)) {
    const now = readJson(LIVE);
    if (now?.failed === id) stop("the new build didn't start.", "The phone app went back to the one before it.");
    if (now?.id === id && (await phoneUp())) return say(`The phone app runs it (${id}).`);
  }
  stop("the phone app didn't change over in time.", "Look at what its tab says.");
}

if (args.has("--back")) {
  if (!buildId(other, outer)) stop("there's no build before this one.");
  await changeOver(other);
  process.exit(0);
}

// What there is to ship, and somewhere to ship it to.
if (path.resolve(git(outer, "remote", "get-url", "nested")) !== root) stop(`${outer} isn't the folder the phone app runs from.`);
if (git(root, "status", "--porcelain")) stop("there are changes here that aren't committed.");
if (git(outer, "status", "--porcelain", "--untracked-files=no")) stop(`there are changes in ${outer} that aren't committed.`);
if (git(outer, "branch", "--show-current") !== "main") stop(`${outer} isn't on main.`);
const treeOf = (folder, commit = "HEAD") => git(folder, "rev-parse", `${commit}^{tree}`);
const tree = treeOf(root);

if (readJson(path.join(root, "node_modules", ".cache", "desk", "checked.json"))?.tree === tree) say("Checked already.");
else {
  const { code, out } = await run(process.execPath, [path.join("scripts", "check.mjs")]);
  if (code) stop(`the check failed.\n${out}`);
  say("Checked: types, lint, every test, nothing private.");
}

if (treeOf(outer) !== tree) {
  git(outer, "fetch", "-q", "nested");
  const theirs = `nested/${git(root, "branch", "--show-current")}`;
  if (treeOf(outer) !== treeOf(outer, git(outer, "merge-base", "HEAD", theirs))) stop("main has changes of its own. Bring those in here first.");
  const changed = git(outer, "diff", "--name-only", "HEAD", theirs).split("\n");
  if (changed.includes("package-lock.json")) stop(`the packages changed. Stop the phone app, then in ${outer}: merge, npm ci, npm run phone.`);
  // Signed by whoever signed the last commit in it.
  const signed = git(root, "log", "-1", "--format=%(trailers)");
  git(outer, "merge", "--no-ff", "-q", theirs, "-m", `Merge: ${git(root, "log", "-1", "--format=%s")}${signed ? `\n\n${signed}` : ""}`);
  if (treeOf(outer) !== tree) stop(`the merge isn't what's here. Look at main in ${outer}.`);
  say(`Merged into main: ${changed.length} file${changed.length === 1 ? "" : "s"}, ${git(outer, "log", "-1", "--format=%h")}.`);
  if (changed.some((f) => f === "scripts/phone.mjs" || f === "scripts/lib.mjs")) say("What keeps the phone app running changed too: that part counts from the next time it's started.");
}

rmSync(path.join(outer, other), { recursive: true, force: true });
const built = await run(process.execPath, [next, "build"], { cwd: outer, env: { ...process.env, DESK_BUILD_DIR: other, NEXT_TELEMETRY_DISABLED: "1" } });
if (built.code || !buildId(other, outer)) stop(`it doesn't build.\n${built.out.slice(-4_000)}`);
const warnings = built.out.split("\n").filter((l) => /warn/i.test(l));
say(`Built in ${built.seconds}s${warnings.length ? `, with warnings:\n${warnings.join("\n")}` : "."}`);
if (git(outer, "status", "--porcelain", "--untracked-files=no")) stop(`the build changed files that git keeps. Look at ${outer}.`);

// The build by itself, on this PC only, with no keys and nothing saved.
const empty = mkdtempSync(path.join(tmpdir(), "desk-ship-"));
const port = await freePort();
const trial = spawn(process.execPath, [path.join(outer, next), "start", outer, "-p", String(port), "-H", "127.0.0.1"], { cwd: empty, env: { ...withoutKeys(outer), DESK_BUILD_DIR: other }, stdio: "ignore", windowsHide: true });
let trying = true;
trial.once("exit", () => (trying = false));
const started = await answers(`http://127.0.0.1:${port}/guide`, 60_000, () => trying);
const bad = started ? (await Promise.all(PAGES.map(async (p) => [p, await statusOf(`http://127.0.0.1:${port}${p}`, 20_000)]))).filter(([, status]) => status !== 200) : [];
trial.kill();
while (trying) await sleep(100);
rmSync(empty, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
if (!started) stop("the new build doesn't start.");
if (bad.length) stop(`pages of the new build don't work: ${bad.map(([p, status]) => `${p} (${status ?? "no answer"})`).join(", ")}.`);
say(`Tried it: ${PAGES.length} pages answer.`);

await changeOver(other);

const waiting = () => git(outer, "rev-list", "--count", "origin/main..main");
if (args.has("--push")) {
  const running = "The phone app has the new build.";
  git(outer, "fetch", "-q", "origin");
  if (git(outer, "rev-list", "--count", "main..origin/main") !== "0") stop("GitHub has commits this PC doesn't.", running);
  const scan = await run(process.execPath, [path.join("scripts", "private.mjs"), "origin/main..main", outer]);
  if (scan.code) stop(`not sent to GitHub.\n${scan.out}`, running);
  git(outer, "push", "-q", "origin", "main");
  say("Sent to GitHub.");
} else if (waiting() !== "0") say("GitHub doesn't have it yet: npm run ship -- --push");
