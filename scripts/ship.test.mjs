// The phone app changing over and `npm run ship`, with a pretend Next in two small repositories of their own. Nothing
// real is touched: a mistake here would take the phone app down.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { freePort, git, run, sleep, writeJson } from "./lib.mjs";

/** Builds whatever app.txt says, which may be something that doesn't work. */
const NEXT = `
const fs = require("node:fs"), path = require("node:path");
const dir = process.env.DESK_BUILD_DIR || ".next", [command, ...rest] = process.argv.slice(2);
if (command === "build") {
  const app = fs.readFileSync("app.txt", "utf8");
  if (app === "doesn't build") process.exit(1);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "app"), app);
  fs.writeFileSync(path.join(dir, "BUILD_ID"), app + " " + Date.now());
} else {
  const app = fs.readFileSync(path.join(rest[0].startsWith("-") ? "." : rest[0], dir, "app"), "utf8");
  const at = (flag) => rest[rest.indexOf(flag) + 1];
  if (app === "doesn't start" && process.env.DESK_LOCK) process.exit(1);
  require("node:http").createServer((req, res) => {
    if (req.url === "/crash") process.exit(1);
    res.statusCode = app === "one page is broken" && req.url === "/track" ? 500 : 200;
    res.end(app);
  }).listen(Number(at("-p")), at("-H"));
}`;

const home = mkdtempSync(path.join(tmpdir(), "desk-ship-test-"));
const [hub, outer, inner] = [path.join(home, "hub.git"), path.join(home, "desk"), path.join(home, "desk", "inner")];
const env = { ...process.env, DESK_PASSCODE: "000000" };
let phone;

const save = (folder, message) => (git(folder, "add", "-A"), git(folder, "commit", "-q", "-m", `${message}\n\nCo-Authored-By: Someone <nobody@example.com>`));
const pretendNext = (folder) => {
  mkdirSync(path.join(folder, "node_modules/next/dist/bin"), { recursive: true });
  writeFileSync(path.join(folder, "node_modules/next/dist/bin/next"), NEXT);
};
/** What the phone app shows. Null when it doesn't answer. */
const shows = (page = "/") => fetch(`http://127.0.0.1:${env.PHONE_PORT}${page}`).then((r) => r.text(), () => null);
/** Commits an app here and ships it. The checks have their own tests: it's marked as checked. */
async function ship(app, ...args) {
  if (app) {
    writeFileSync(path.join(inner, "app.txt"), app);
    save(inner, app);
  }
  writeJson(path.join(inner, "node_modules/.cache/desk/checked.json"), { tree: git(inner, "rev-parse", "HEAD^{tree}") });
  return run(process.execPath, [path.join(inner, "scripts/ship.mjs"), ...args], { cwd: inner, env });
}

before(async () => {
  env.PHONE_PORT = String(await freePort());
  mkdirSync(outer);
  cpSync(import.meta.dirname, path.join(outer, "scripts"), { recursive: true });
  writeFileSync(path.join(outer, ".gitignore"), "node_modules\n.cache\n.next*\n.env.local\ninner\n");
  writeFileSync(path.join(outer, "app.txt"), "first");
  git(home, "init", "-q", "--bare", "-b", "main", hub);
  git(home, "init", "-q", "-b", "main", outer);
  for (const [name, value] of [["user.name", "Someone"], ["user.email", ""], ["core.autocrlf", "false"]]) git(outer, "config", name, value);
  save(outer, "first");
  git(outer, "remote", "add", "origin", hub);
  git(outer, "push", "-q", "-u", "origin", "main");
  git(home, "clone", "-q", "-c", "core.autocrlf=false", "-c", "user.name=Someone", "-c", "user.email=", outer, inner);
  git(inner, "checkout", "-q", "-b", "pro-desk");
  git(outer, "remote", "add", "nested", inner);
  for (const folder of [outer, inner]) pretendNext(folder);
  phone = spawn(process.execPath, [path.join(outer, "scripts/phone.mjs")], { cwd: outer, env, stdio: "ignore" });
  for (let i = 0; i < 60 && (await shows()) !== "first"; i += 1) await sleep(250);
});

after(async () => {
  // It stops what it runs first, which a kill on Windows doesn't give it time for.
  await shows("/crash");
  phone?.kill();
  await sleep(500);
  rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});

test("a new build takes over, and one that doesn't work never does", async () => {
  assert.equal(await shows(), "first");
  const good = await ship("second");
  assert.equal(good.code, 0, good.out);
  assert.equal(await shows(), "second");
  assert.equal(git(outer, "log", "-1", "--format=%s|%(trailers:key=Co-Authored-By,valueonly)"), "Merge: second|Someone <nobody@example.com>");

  for (const [app, why] of [["doesn't build", /it doesn't build/], ["one page is broken", /\/track \(500\)/], ["doesn't start", /went back to the one before it/]]) {
    const { code, out } = await ship(app);
    assert.equal(code, 1, out);
    assert.match(out, why);
    assert.equal(await shows(), "second", `still there after: ${app}`);
  }

  assert.equal((await ship("third")).code, 0);
  assert.equal(await shows(), "third");
  assert.equal((await ship(null, "--back")).code, 0);
  assert.equal(await shows(), "second");
});

test("it stays with the build it has when nothing says which one it should be", async () => {
  // The other folder has the third, which is the first one it would find.
  rmSync(path.join(outer, ".cache/phone-build.json"));
  await sleep(1_500);
  assert.equal(await shows(), "second");
});

test("it's started again after a crash", async () => {
  await shows("/crash");
  assert.equal(await shows(), null);
  for (let i = 0; i < 40 && (await shows()) == null; i += 1) await sleep(250);
  assert.equal(await shows(), "second");
});

test("nothing private goes to GitHub, not even in a commit that a later one undoes", async () => {
  writeFileSync(path.join(inner, ".env.local"), "PRETEND_API_KEY=not-a-real-key-1234\n");
  const refused = await ship("key: not-a-real-key-1234", "--push").then(() => ship("fourth", "--push"));
  assert.equal(refused.code, 1, refused.out);
  assert.match(refused.out, /not sent to GitHub/);
  assert.match(refused.out, /app\.txt: PRETEND_API_KEY/);
  assert.doesNotMatch(refused.out, /not-a-real-key/);
  assert.equal(git(hub, "log", "-1", "--format=%s", "main"), "first");

  writeFileSync(path.join(inner, ".env.local"), "");
  // What git doesn't show the lines of, and a message with a list in it.
  const scan = (range) => run(process.execPath, [path.join(inner, "scripts/private.mjs"), range, inner], { cwd: inner, env });
  const start = git(inner, "rev-parse", "HEAD");
  git(inner, "checkout", "-q", "-b", "aside");
  mkdirSync(path.join(inner, ".cache/prices"), { recursive: true });
  writeFileSync(path.join(inner, ".cache/prices/NBA_lines.json.br"), Buffer.from([0, 1, 2, 0]));
  writeFileSync(path.join(inner, "big.bin"), Buffer.alloc(700_000));
  git(inner, "add", "-f", ".cache/prices/NBA_lines.json.br", "big.bin");
  git(inner, "commit", "-q", "-m", "prices");
  git(inner, "rm", "-q", ".cache/prices/NBA_lines.json.br", "big.bin");
  git(inner, "commit", "-q", "-m", "without them\n\n- a list\n- with not-a-real-key-1234 in it");
  writeFileSync(path.join(inner, ".env.local"), "PRETEND_API_KEY=not-a-real-key-1234\n");
  const { code, out } = await scan(`${start}..aside`);
  assert.equal(code, 1, out);
  assert.match(out, /NBA_lines\.json\.br: saved data/);
  assert.match(out, /big\.bin: too big/);
  assert.match(out, /its message: PRETEND_API_KEY/);
  writeFileSync(path.join(inner, ".env.local"), "");
  git(inner, "checkout", "-q", "pro-desk");
  const sent = await ship(null, "--push");
  assert.equal(sent.code, 0, sent.out);
  assert.equal(git(hub, "log", "-1", "--format=%s", "main"), "Merge: fourth");
});
