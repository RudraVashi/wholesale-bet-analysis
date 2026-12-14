// Backtests the desk's history estimate on the ESPN game logs cached in .cache/.
//
//   npm run backtest
//
// For every player game with at least 10 earlier games, it predicts the chance
// of going over a line using only the earlier games, then scores the
// prediction against what happened. Lines are made the way a book might: the
// median of the last 10 games (main), and about 25% easier or 30% harder
// (goblin- and demon-like). Lower log loss and Brier score are better.
//
// It reads only the cache (no network); open player histories in the app to
// cache more players.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { normalizeGamelog } from "../src/lib/server/espn";
import { countChance, distChance, historyChance } from "../src/lib/model";
import { statValue, supportedStat, type GameLogEntry, type ResearchLeague } from "../src/lib/research";

const STATS: Record<ResearchLeague, string[]> = {
  NBA: ["Points", "Rebounds", "Assists", "3-PT Made", "Pts+Rebs+Asts"],
  NFL: ["Pass Yards", "Rush Yards", "Receiving Yards", "Receptions"],
  NHL: ["Shots On Goal", "Goalie Saves", "Points"],
};
const MINUTES: Partial<Record<ResearchLeague, string>> = { NBA: "minutes", NHL: "timeOnIcePerGame" };

const cacheDir = path.resolve(import.meta.dirname, "..", ".cache");

function loadPlayers(): { league: ResearchLeague; id: string; logs: GameLogEntry[] }[] {
  const byPlayer = new Map<string, { league: ResearchLeague; id: string; logs: Map<string, GameLogEntry> }>();
  for (const f of readdirSync(cacheDir)) {
    const m = /^espn-log-(NBA|NFL|NHL)-(\d+)-[a-z0-9]+\.json$/.exec(f);
    if (!m) continue;
    const league = m[1] as ResearchLeague;
    const key = `${league}|${m[2]}`;
    let raw: { v?: unknown };
    try {
      raw = JSON.parse(readFileSync(path.join(cacheDir, f), "utf8"));
    } catch {
      continue;
    }
    if (!raw.v) continue;
    const entries = normalizeGamelog(league, raw.v as never);
    const p = byPlayer.get(key) ?? { league, id: m[2]!, logs: new Map() };
    for (const e of entries) if (!e.postseason) p.logs.set(e.date, e);
    byPlayer.set(key, p);
  }
  return [...byPlayer.values()].map((p) => ({
    league: p.league,
    id: p.id,
    logs: [...p.logs.values()].sort((a, b) => Date.parse(a.date) - Date.parse(b.date)),
  }));
}

const roundHalf = (x: number) => Math.floor(x) + 0.5;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

type Model = (prior: number[], line: number, priorMinutes: number[] | null) => number;

// The production functions (src/lib/model.ts), plus the distribution model alone for reference.
const MODELS: Record<string, Model> = {
  "hit count (old desk)": (prior, line) => countChance(prior, line),
  "distribution + minutes": (prior, line, mins) => distChance(prior, mins, line) ?? 0.5,
  "desk (60/40 blend)": (prior, line, mins) => historyChance(prior, mins, line) ?? 0.5,
};
const BASE = "hit count (old desk)";

interface Score {
  n: number;
  logLoss: number;
  brier: number;
  /** Calibration: [predicted sum, outcome sum, count] per 10% bucket. */
  buckets: [number, number, number][];
}
const newScore = (): Score => ({ n: 0, logLoss: 0, brier: 0, buckets: Array.from({ length: 10 }, () => [0, 0, 0]) });

function add(s: Score, p: number, y: 0 | 1) {
  const c = Math.min(0.995, Math.max(0.005, p));
  s.n += 1;
  s.logLoss += -(y * Math.log(c) + (1 - y) * Math.log(1 - c));
  s.brier += (c - y) ** 2;
  const b = s.buckets[Math.min(9, Math.floor(c * 10))]!;
  b[0] += c;
  b[1] += y;
  b[2] += 1;
}

const players = loadPlayers();
const kinds = ["main", "goblin", "demon"] as const;
const scores = new Map<string, Record<(typeof kinds)[number] | "all", Score>>();
for (const name of Object.keys(MODELS)) scores.set(name, { main: newScore(), goblin: newScore(), demon: newScore(), all: newScore() });

const perLeague = new Map<string, number>();
const byLeague = new Map<string, Map<string, Score>>();
for (const p of players) {
  for (const stat of STATS[p.league]) {
    if (!supportedStat(p.league, stat)) continue;
    const mk = MINUTES[p.league];
    const rows = p.logs
      .map((e) => ({ v: statValue(p.league, stat, e), m: mk ? e.stats[mk] : undefined }))
      .filter((r): r is { v: number; m: number | undefined } => r.v != null);
    for (let i = 10; i < rows.length; i++) {
      // Newest first, games before this one only.
      const prior = rows.slice(0, i).reverse();
      const values = prior.map((r) => r.v);
      const mins = mk ? prior.map((r) => r.m ?? NaN) : null;
      const actual = rows[i]!.v;
      const main = roundHalf(median(values.slice(0, 10)));
      if (main < 0.5) continue;
      const lines: Record<(typeof kinds)[number], number> = {
        main,
        goblin: roundHalf(main * 0.75),
        demon: roundHalf(main * 1.3),
      };
      for (const k of kinds) {
        const line = lines[k];
        if (k !== "main" && (line === main || line < 0.5)) continue;
        if (actual === line) continue;
        const y: 0 | 1 = actual > line ? 1 : 0;
        for (const [name, model] of Object.entries(MODELS)) {
          const pr = model(values, line, mins);
          const s = scores.get(name)!;
          add(s[k], pr, y);
          add(s.all, pr, y);
          const bl = byLeague.get(p.league) ?? new Map<string, Score>();
          if (!bl.has(name)) bl.set(name, newScore());
          add(bl.get(name)!, pr, y);
          byLeague.set(p.league, bl);
        }
        perLeague.set(p.league, (perLeague.get(p.league) ?? 0) + 1);
      }
    }
  }
}

const fmt = (x: number, d = 4) => x.toFixed(d);
console.log(`Players: ${players.length} · predictions per model: ${[...perLeague].map(([l, n]) => `${l} ${n}`).join(", ")}\n`);
console.log("Model".padEnd(26) + ["all", ...kinds].map((k) => `${k} logloss / brier`.padStart(26)).join(""));
const base = scores.get(BASE)!;
for (const [name, s] of scores) {
  console.log(
    name.padEnd(26) +
      (["all", ...kinds] as const)
        .map((k) => `${fmt(s[k].logLoss / s[k].n)} / ${fmt(s[k].brier / s[k].n)}`.padStart(26))
        .join(""),
  );
}
console.log(`\nLog loss change vs ${BASE} (negative = better):`);
for (const [name, s] of scores) {
  if (name === BASE) continue;
  console.log(
    "  " +
      name.padEnd(24) +
      (["all", ...kinds] as const)
        .map((k) => `${k} ${(((s[k].logLoss / s[k].n) / (base[k].logLoss / base[k].n) - 1) * 100).toFixed(2)}%`.padEnd(18))
        .join(""),
  );
}

console.log(`\nBy league, log loss change vs ${BASE}:`);
for (const [league, bl] of byLeague) {
  const cur = bl.get(BASE)!;
  console.log(
    `  ${league.padEnd(4)} ` +
      [...bl].filter(([n]) => n !== BASE).map(([n, sc]) => `${n} ${(((sc.logLoss / sc.n) / (cur.logLoss / cur.n) - 1) * 100).toFixed(2)}%`).join(" · "),
  );
}

const show = process.argv.find((a) => a.startsWith("--calibration="))?.split("=")[1];
for (const name of show ? [show] : [BASE, "desk (60/40 blend)"]) {
  const s = scores.get(name);
  if (!s) continue;
  console.log(`\nCalibration · ${name} (predicted → happened, games):`);
  for (const k of kinds) {
    const rows = s[k].buckets
      .filter((b) => b[2] >= 30)
      .map((b) => `${Math.round((b[0] / b[2]) * 100)}→${Math.round((b[1] / b[2]) * 100)}% (${b[2]})`);
    console.log(`  ${k.padEnd(7)} ${rows.join("  ")}`);
  }
}
