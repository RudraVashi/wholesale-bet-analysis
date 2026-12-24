// What the desk's own commands share (check, try, phone, ship).

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";

/** This copy of the project. */
export const root = path.resolve(import.meta.dirname, "..");
export const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** What .env.local sets, by name. Never print a value from it. */
export function envLocal(folder = root) {
  const file = path.join(folder, ".env.local");
  if (!existsSync(file)) return {};
  return Object.fromEntries(
    readFileSync(file, "utf8")
      .split(/\r?\n/)
      .flatMap((line) => {
        const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
        return m ? [[m[1], m[2].replace(/^["']|["']$/g, "")]] : [];
      }),
  );
}

/** The environment for a copy that may not touch anything real: every name in .env.local set to nothing, which Next leaves alone. */
export const withoutKeys = (folder = root) => ({
  ...process.env,
  ...Object.fromEntries(Object.keys(envLocal(folder)).map((name) => [name, ""])),
  DESK_LOCK: "",
  DESK_PREGAME: "off",
  NEXT_TELEMETRY_DISABLED: "1",
});

export function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}
/** Whole or not at all: someone may be reading it. */
export function writeJson(file, data) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify(data));
  renameSync(`${file}.tmp`, file);
}

/** Runs git in a folder and gives what it says. Stops everything when it fails. */
export function git(folder, ...args) {
  const r = spawnSync("git", ["-C", folder, ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args[0]} in ${folder}: ${(r.stderr || r.stdout).trim()}`);
  return r.stdout.trim();
}

/** Runs a program to its end: how it ended, everything it said, and how long it took. */
export function run(command, args, options = {}) {
  const from = Date.now();
  return new Promise((done) => {
    const child = spawn(command, args, { cwd: root, windowsHide: true, ...options, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    for (const s of [child.stdout, child.stderr]) s.setEncoding("utf8").on("data", (d) => (out += d));
    child.once("error", (e) => done({ code: 1, out: String(e), seconds: 0 }));
    child.once("close", (code) => done({ code: code ?? 1, out, seconds: Math.round((Date.now() - from) / 1000) }));
  });
}

/** The status a page answers with, or null when nothing does. */
export const statusOf = (url, ms = 5_000) => fetch(url, { signal: AbortSignal.timeout(ms), redirect: "manual" }).then(async (r) => (await r.arrayBuffer(), r.status), () => null);

/** A port nothing is using. */
export const freePort = () =>
  new Promise((done, fail) => {
    const s = createServer().once("error", fail);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => done(port));
    });
  });

/** Waits until a page answers as it should. `going`: false once there's no point any more. */
export async function answers(url, ms, going = () => true) {
  for (const end = Date.now() + ms; Date.now() < end && going(); await sleep(250)) if ((await statusOf(url)) === 200) return true;
  return false;
}

// ---------------------------------------------------------------------------
// The phone app's builds

export const PHONE_PORT = Number(process.env.PHONE_PORT ?? 43128);
/** It has two folders for them: one runs while the next one is built in the other. */
export const BUILDS = [".next-a", ".next-b"];
/** Which one should be running, set by ship, and which one is, set by the phone app itself. */
export const WANTED = path.join(root, ".cache", "phone-build.json");
export const LIVE = path.join(root, ".cache", "phone-live.json");
export const otherBuild = (dir) => (dir === BUILDS[0] ? BUILDS[1] : BUILDS[0]);
/** A finished build's name. Null when there's none. */
export function buildId(dir, folder = root) {
  const file = path.join(folder, dir, "BUILD_ID");
  return existsSync(file) ? readFileSync(file, "utf8").trim() : null;
}
