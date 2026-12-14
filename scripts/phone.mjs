// Serves the desk to your phone over your Wi-Fi: npm run phone
//
// 1. Makes sure a passcode is set (DESK_PASSCODE in .env.local); creates a
//    6-digit one the first time and shows it here.
// 2. Builds the app (skip with: npm run phone -- --skip-build).
// 3. Starts it on every network address of this PC with the passcode lock
//    on, and prints the address to open on your phone.
//
// The normal dev server (npm run dev) is untouched and stays unlocked.

import { spawn, spawnSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { existsSync, readFileSync, appendFileSync, rmSync } from "node:fs";
import { networkInterfaces } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const envFile = path.join(root, ".env.local");
const port = Number(process.env.PHONE_PORT ?? 43128);
const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");

/** Reads one key from .env.local without printing or touching anything else in it. */
function envLocal(key) {
  if (!existsSync(envFile)) return null;
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && m[1] === key) return m[2].replace(/^["']|["']$/g, "").trim() || null;
  }
  return null;
}

let code = process.env.DESK_PASSCODE?.trim() || envLocal("DESK_PASSCODE");
let created = false;
if (!code) {
  code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const existing = existsSync(envFile) ? readFileSync(envFile, "utf8") : "";
  const lead = existing.length && !existing.endsWith("\n") ? "\n" : "";
  appendFileSync(envFile, `${lead}# Passcode for using the desk on your phone (npm run phone). Change it any time.\nDESK_PASSCODE=${code}\n`);
  created = true;
}

if (!process.argv.includes("--skip-build")) {
  // Type files left by an old `npm run dev` can name pages that no longer
  // exist and fail the build's type check. The dev server rewrites them.
  rmSync(path.join(root, ".next", "dev", "types"), { recursive: true, force: true });
  console.log("Building the desk (about a minute)…");
  const built = spawnSync(process.execPath, [nextBin, "build"], { cwd: root, stdio: "inherit" });
  if (built.status !== 0) process.exit(built.status ?? 1);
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

const server = spawn(process.execPath, [nextBin, "start", "-H", "0.0.0.0", "-p", String(port)], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, DESK_LOCK: "1", DESK_PASSCODE: code },
});
server.on("exit", (c) => process.exit(c ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => server.kill(sig));
