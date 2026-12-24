// Looks for anything private in what git has, or would have: node scripts/private.mjs [a range of commits [in which folder]]
//
// The project's page on GitHub is public. This looks for keys, the passcode, the alerts' topic, this PC's addresses and
// home folder, and saved prices, which most sources don't let anyone pass on. With a range, like origin/main..HEAD, it
// looks at every line those commits add, also ones a later commit took out: they'd still be there to find. It says where
// something is and what kind, never what it is. Part of npm run check.

import { spawnSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { homedir, networkInterfaces, userInfo } from "node:os";
import path from "node:path";
import { envLocal, git, readJson, root } from "./lib.mjs";

const range = process.argv[2];
const folder = path.resolve(root, process.argv[3] ?? ".");
/** Text this long isn't written by hand. */
const BIG = 600_000;
const SAVED = /(^|\/)\.cache\/(?!\.gitkeep$)|\.json\.br$|\.har$|(^|\/)\.env(?!\.example$)|\.pem$/;

const outer = path.resolve(root, "..");
/** What mustn't be in there, by what it is. */
const secrets = [];
for (const copy of [root, outer]) {
  for (const [name, value] of Object.entries(envLocal(copy))) if (/KEY|PASSCODE|TOKEN|SECRET/.test(name) && value.length >= 6) secrets.push([name, value]);
  const topic = readJson(path.join(copy, ".cache", "alerts-setting.json"))?.topic;
  if (typeof topic === "string" && topic.length >= 6) secrets.push(["the alerts' topic", topic]);
}
const home = homedir();
for (const at of new Set([home, home.replaceAll("\\", "/"), home.replaceAll("\\", "\\\\")])) secrets.push(["this PC's home folder", at]);
if (userInfo().username.length >= 4) secrets.push(["the name of this PC's account", `Users/${userInfo().username}`]);
for (const list of Object.values(networkInterfaces())) for (const a of list ?? []) if (!a.internal && !a.address.startsWith("192.168.56.")) secrets.push(["this PC's address", a.address]);
const email = git(root, "config", "--default", "", "--get", "user.email");
if (email) secrets.push(["an email address", email]);

const found = new Set();
const look = (text, where) => {
  for (const [what, value] of secrets) if (text.includes(value)) found.add(`${where}: ${what}`);
};

if (range) {
  // A merge is held against what it was merged into, so nothing can come in with one unseen.
  const log = (...how) => git(folder, "-c", "core.quotePath=false", "log", "--no-color", "--no-ext-diff", "--no-renames", "--diff-merges=first-parent", ...how, range).split("\n");
  let commit = "";
  let file = "";
  for (const line of log("-p", "--format=commit %h")) {
    if (line.startsWith("commit ")) commit = line.slice(7);
    else if (line.startsWith("+")) {
      if (line.startsWith("+++ b/")) file = line.slice(6);
      look(line, `${commit} ${file}`);
    }
  }
  // By name and size as well: of a file that isn't text, like saved prices, the lines above say nothing.
  const blobs = [];
  for (const line of log("--raw", "--no-abbrev", "--diff-filter=d", "--format=commit %h")) {
    if (line.startsWith("commit ")) commit = line.slice(7);
    const [, blob, name] = /^:\d+ \d+ \w+ (\w+) \w+\t(.+)$/.exec(line) ?? [];
    if (!blob) continue;
    if (SAVED.test(name)) found.add(`${commit} ${name}: saved data or settings`);
    blobs.push({ blob, where: `${commit} ${name}`, name });
  }
  const sizes = spawnSync("git", ["-C", folder, "cat-file", "--batch-check=%(objectsize)"], { input: blobs.map((b) => `${b.blob}\n`).join(""), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).stdout.split("\n");
  blobs.forEach(({ where, name }, i) => {
    // One whose size can't be read hasn't been looked at.
    if (!(Number(sizes[i] || NaN) <= BIG) && !name.endsWith("package-lock.json")) found.add(`${where}: too big to be written by hand, so probably data`);
  });
  // Messages by themselves: next to the changes there's no telling a list in one from a line that was taken out.
  for (const said of git(folder, "log", "--format=%x00%h%n%B", range).split("\0").filter(Boolean)) look(said, `${said.split("\n", 1)[0]}, its message`);
} else {
  for (const file of git(root, "ls-files", "-co", "--exclude-standard").split("\n").filter(Boolean)) {
    if (SAVED.test(file)) found.add(`${file}: saved data or settings`);
    const at = path.join(root, file);
    if (!statSync(at, { throwIfNoEntry: false })?.isFile()) continue;
    if (statSync(at).size > BIG && !file.endsWith("package-lock.json")) found.add(`${file}: too big to be written by hand, so probably data`);
    look(readFileSync(at, "utf8"), file);
  }
}

if (found.size) {
  console.log(`Private things in ${range ?? "the project's files"}:\n${[...found].map((f) => `  ${f}`).join("\n")}`);
  process.exit(1);
}
console.log(`Nothing private in ${range ?? "the project's files"}.`);
