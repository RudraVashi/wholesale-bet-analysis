// Looks for anything private in what git has, or would have: node scripts/private.mjs [a range of commits [in which folder]]
//
// The project's page on GitHub is public. This looks for keys, the passcode, the alerts' topic, this PC's addresses and
// home folder, and saved prices, which most sources don't let anyone pass on. With a range, like origin/main..HEAD, it
// looks at every line those commits add, also ones a later commit took out: they'd still be there to find. It says where
// something is and what kind, never what it is. Part of npm run check.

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
  let commit = "";
  let file = "";
  // A merge is held against what it was merged into, so nothing can come in with one unseen.
  for (const line of git(folder, "log", "-p", "--no-color", "--no-ext-diff", "--diff-merges=first-parent", "--format=commit %h%n%B", range).split("\n")) {
    if (line.startsWith("commit ")) commit = line.slice(7);
    else if (line.startsWith("+++ b/")) {
      file = line.slice(6);
      if (SAVED.test(file)) found.add(`${commit} ${file}: saved data or settings`);
    } else if (line.startsWith("+")) look(line, `${commit} ${file}`);
    else if (!/^[ @\-d]/.test(line)) look(line, `${commit}, its message`);
  }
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
