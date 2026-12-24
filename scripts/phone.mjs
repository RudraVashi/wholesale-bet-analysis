// Serves the desk to your phone over your Wi-Fi: npm run phone
//
// 1. Makes sure a passcode is set (DESK_PASSCODE in .env.local); creates a
//    6-digit one the first time and shows it here.
// 2. Builds the app (skip with: npm run phone -- --skip-build).
// 3. Starts it on every network address of this PC with the passcode lock
//    on, and prints the address to open on your phone.
// 4. Stays with it. When `npm run ship` has a newer build ready it changes
//    over within seconds, and back again if that one doesn't start. When the
//    app stops by itself it's started again.
//
// The normal dev server (npm run dev) is untouched and stays unlocked.

import { spawn, spawnSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { answers, BUILDS, buildId, envLocal, LIVE, nextBin, otherBuild, PHONE_PORT as port, readJson, root, sleep, WANTED, writeJson } from "./lib.mjs";

const envFile = path.join(root, ".env.local");
let code = process.env.DESK_PASSCODE?.trim() || envLocal().DESK_PASSCODE;
let created = false;
if (!code) {
  code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const existing = existsSync(envFile) ? readFileSync(envFile, "utf8") : "";
  const lead = existing.length && !existing.endsWith("\n") ? "\n" : "";
  appendFileSync(envFile, `${lead}# Passcode for using the desk on your phone (npm run phone). Change it any time.\nDESK_PASSCODE=${code}\n`);
  created = true;
}

/** The build that should be running: the last one asked for, or whichever there is. */
function wanted() {
  const dir = [readJson(WANTED)?.dir, ...BUILDS, ".next"].find((d) => d && buildId(d));
  return dir ? { dir, id: buildId(dir) } : null;
}

if (!process.argv.includes("--skip-build") || !wanted()) {
  console.log("Building the desk (about a minute)…");
  const dir = otherBuild(wanted()?.dir);
  const built = spawnSync(process.execPath, [nextBin, "build"], { cwd: root, stdio: "inherit", env: { ...process.env, DESK_BUILD_DIR: dir } });
  if (built.status !== 0) process.exit(built.status ?? 1);
  writeJson(WANTED, { dir });
}

// Wi-Fi first; virtual adapters (VirtualBox, Hyper-V, WSL, VPNs) last, since a phone can't reach them.
const isVirtual = (name, ip) => /virtual|vbox|vmware|vethernet|hyper-v|wsl|docker|loopback|tailscale|zerotier/i.test(name) || ip.startsWith("192.168.56.");
const rank = (name, ip) => (isVirtual(name, ip) ? 3 : /wi-?fi|wlan|wireless/i.test(name) ? 0 : /ethernet|^eth|^en/i.test(name) ? 1 : 2);
const addresses = Object.entries(networkInterfaces())
  .flatMap(([name, list]) => (list ?? []).filter((a) => a.family === "IPv4" && !a.internal).map((a) => ({ name, ip: a.address })))
  .sort((a, b) => rank(a.name, a.ip) - rank(b.name, b.ip));

const line = "─".repeat(60);
console.log(`\n${line}`);
console.log(" Edge Desk is ready for your phone.\n");
console.log(" On your phone (same Wi-Fi as this PC), open:");
if (!addresses.length) console.log("    (no network found: is this PC on Wi-Fi?)");
addresses.forEach(({ name, ip }, i) => {
  const note = isVirtual(name, ip) ? "virtual adapter, probably not reachable" : i === 0 ? "try this one first" : name;
  console.log(`    http://${ip}:${port}   (${i === 0 && !isVirtual(name, ip) ? `${name}, try this one first` : note})`);
});
console.log(`\n Passcode: ${code}${created ? "   (new: saved in .env.local, change it there any time)" : "   (from DESK_PASSCODE in .env.local)"}`);
console.log("\n Add it to your home screen:");
console.log("    iPhone: Share → Add to Home Screen");
console.log("    Android: ⋮ menu → Add to Home screen");
console.log("\n If your phone can't connect, allow Node.js through Windows Firewall");
console.log(" on private networks when Windows asks, and make sure your Wi-Fi is");
console.log(" set to a Private network on this PC. Ctrl+C here stops it.");
console.log(`${line}\n`);

let server = null;
/** Set while it's being stopped on purpose. */
let ending = false;
function start({ dir }) {
  ending = false;
  server = spawn(process.execPath, [nextBin, "start", "-H", "0.0.0.0", "-p", String(port)], {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, DESK_BUILD_DIR: dir, DESK_LOCK: "1", DESK_PASSCODE: code },
  });
  const mine = server;
  mine.once("exit", () => mine === server && (server = null));
}
async function stop() {
  ending = true;
  server?.kill();
  while (server) await sleep(100);
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => void stop().then(() => process.exit(0)));

/** How long a build gets to start answering. */
const START_MS = 60_000;
/** One that stops by itself is started again after a moment, or a few minutes when it keeps doing that. */
const AGAIN = { soon: 3_000, later: 5 * 60_000, times: 5, within: 10 * 60_000 };
const up = () => answers(`http://127.0.0.1:${port}/unlock`, START_MS, () => server != null);
/** For `npm run ship`: what's running, and what became of the last one it asked for. */
const say = (now, failed) => writeJson(LIVE, { ...now, pid: process.pid, at: new Date().toISOString(), ...(failed ? { failed } : {}) });

/** The build asked for since. Null while that can't be read: what's running stays then. */
function asked() {
  const dir = readJson(WANTED)?.dir;
  const id = dir ? buildId(dir) : null;
  return id ? { dir, id } : null;
}

let running = wanted();
// From here on only what's asked for counts, not a folder that's being filled.
writeJson(WANTED, { dir: running.dir });
start(running);
if (await up()) say(running);
const stops = [];
for (;;) {
  await sleep(500);
  if (ending) continue;
  const next = asked();
  if (next && next.id !== running.id) {
    console.log(`\nChanging over to a newer build (${next.id})…`);
    await stop();
    start(next);
    if (await up()) {
      running = next;
      say(running);
      console.log("It's running.\n");
    } else {
      console.log("It didn't start, so the one before it is back.\n");
      writeJson(WANTED, { dir: running.dir });
      await stop();
      start(running);
      await up();
      say(running, next.id);
    }
  } else if (!server) {
    stops.push(Date.now());
    const often = stops.filter((t) => Date.now() - t < AGAIN.within).length > AGAIN.times;
    console.log(`\nThe desk stopped by itself. Starting it again ${often ? "in 5 minutes, since it keeps doing that" : "now"}…`);
    await sleep(often ? AGAIN.later : AGAIN.soon);
    start(running);
    await up();
  }
}
