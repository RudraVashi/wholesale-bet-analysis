// Backtests the same-game correlation estimate (src/lib/correlation.ts) on the
// ESPN game logs cached in .cache/, and builds its pooled table.
//
//   npm run backtest:corr             backtest only
//   npm run backtest:corr -- --write  also rebuild src/lib/correlation-priors.ts from every cached game
//
// The pooled table is learned from games before CUTOFF (last season) and
// tested on games after it (this season), so it never sees a result it is
// scored on. For each test game, every pair of cached players in it (as
// teammates or opponents) and each player's own pairs of stats get a line per
// leg the way the history backtest makes them (the median of the last 10
// games) and a chance per leg from the desk's history model, both from earlier
// games only. Each variant then predicts the four joint outcomes (both over,
// one, the other, neither); lower log loss is better. "Both over" calibration
// shows whether the predicted lift over independence actually happens.
//
// It reads only the cache (no network).

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { blendRho, latentFromSpearman, pairKey, rankUnits, RHO_LIMIT, sharedValues, SHRINK_GAMES, spearman, type Relation } from "../src/lib/correlation";
import { historyChance } from "../src/lib/model";
import { bvn, normInv } from "../src/lib/mvn";
import { normalizeGamelog } from "../src/lib/server/espn";
import { canonStatKey, researchStats, statValue, type GameLogEntry, type ResearchLeague } from "../src/lib/research";

const LEAGUES: ResearchLeague[] = ["NBA", "NFL", "NHL"];
/** Last season trains the pooled table; this season tests it. */
const CUTOFF = Date.parse("2026-08-01T00:00:00Z");
/** The props tested (common ones; the pooled table covers every stat). */
const EVAL_STATS: Record<ResearchLeague, string[]> = {
  NBA: ["Points", "Rebounds", "Assists", "3-PT Made", "Pts+Rebs+Asts"],
  NFL: ["Pass Yards", "Rush Yards", "Receiving Yards", "Receptions"],
  NHL: ["Shots On Goal", "Goalie Saves", "Points"],
};
const MINUTES: Partial<Record<ResearchLeague, string>> = { NBA: "minutes", NHL: "timeOnIcePerGame" };
const SHRINKS = [5, 15, 30, 60, 120];
/** Pooled values need this many games. */
const MIN_POOLED = 50;

const root = path.resolve(import.meta.dirname, "..");
const cacheDir = path.join(root, ".cache");

interface Player {
  league: ResearchLeague;
  id: string;
  /** Oldest first. */
  logs: GameLogEntry[];
}

function loadPlayers(): Player[] {
  const byPlayer = new Map<string, { league: ResearchLeague; id: string; logs: Map<string, GameLogEntry> }>();
  for (const f of readdirSync(cacheDir)) {
    const m = /^espn-log-(NBA|NFL|NHL)-(\d+)-[a-z0-9]+\.json$/.exec(f);
    if (!m) continue;
    let raw: { v?: unknown };
    try {
      raw = JSON.parse(readFileSync(path.join(cacheDir, f), "utf8"));
    } catch {
      continue;
    }
    if (!raw.v) continue;
    const league = m[1] as ResearchLeague;
    const key = `${league}|${m[2]}`;
    const p = byPlayer.get(key) ?? { league, id: m[2]!, logs: new Map() };
    for (const e of normalizeGamelog(league, raw.v as never)) if (e.gameId && !e.postseason && e.final !== false) p.logs.set(e.gameId, e);
    byPlayer.set(key, p);
  }
  return [...byPlayer.values()].map((p) => ({
    league: p.league,
    id: p.id,
    logs: [...p.logs.values()].sort((a, b) => Date.parse(a.date) - Date.parse(b.date)),
  }));
}

// ---------------------------------------------------------------------------
// The pooled table: each player's stat as normal scores over their own games,
// then the correlation of those scores over every shared game, by relation
// and stat pair.

type Priors = Record<string, Record<string, Record<string, [number, number]>>>;

function learnPriors(players: Player[], keep: (e: GameLogEntry) => boolean): { priors: Priors; games: number } {
  const priors: Priors = {};
  let games = 0;
  for (const league of LEAGUES) {
    const stats = researchStats(league);
    const ps = players.filter((p) => p.league === league);
    // Normal scores per player and stat, by game id. A stat the player rarely records is left out.
    const Z = new Map<Player, Map<string, Map<string, number>>>();
    for (const pl of ps) {
      const logs = pl.logs.filter(keep);
      games += logs.length;
      const byStat = new Map<string, Map<string, number>>();
      for (const s of stats) {
        const rows = logs.map((e) => ({ id: e.gameId!, v: statValue(league, s, e) })).filter((r): r is { id: string; v: number } => r.v != null);
        if (rows.length < 10 || rows.filter((r) => r.v !== 0).length < rows.length * 0.2) continue;
        const u = rankUnits(rows.map((r) => r.v));
        byStat.set(s, new Map(rows.map((r, i) => [r.id, normInv(u[i]!)])));
      }
      Z.set(pl, byStat);
    }
    const acc = new Map<string, { xy: number; xx: number; yy: number; n: number }>();
    const add = (relation: Relation, sa: string, sb: string, za: number, zb: number) => {
      const k = `${relation}§${pairKey(sa, sb)}`;
      const a = acc.get(k) ?? { xy: 0, xx: 0, yy: 0, n: 0 };
      a.xy += za * zb;
      a.xx += za * za;
      a.yy += zb * zb;
      a.n += 1;
      acc.set(k, a);
    };
    // One player's two stats.
    for (const pl of ps) {
      const byStat = Z.get(pl)!;
      const own = [...byStat.keys()];
      for (let i = 0; i < own.length; i++)
        for (let j = i + 1; j < own.length; j++) {
          const A = byStat.get(own[i]!)!;
          const B = byStat.get(own[j]!)!;
          for (const [id, za] of A) {
            const zb = B.get(id);
            if (zb != null) add("same", own[i]!, own[j]!, za, zb);
          }
        }
    }
    // Two players in one game.
    const byGame = new Map<string, { pl: Player; e: GameLogEntry }[]>();
    for (const pl of ps) for (const e of pl.logs) if (keep(e)) byGame.set(e.gameId!, [...(byGame.get(e.gameId!) ?? []), { pl, e }]);
    for (const [id, roster] of byGame) {
      for (let x = 0; x < roster.length; x++)
        for (let y = x + 1; y < roster.length; y++) {
          const A = roster[x]!;
          const B = roster[y]!;
          if (!A.e.teamId || !B.e.teamId) continue;
          const relation: Relation = A.e.teamId === B.e.teamId ? "teammates" : "opponents";
          const za = Z.get(A.pl)!;
          const zb = Z.get(B.pl)!;
          for (const [sa, ma] of za) {
            const va = ma.get(id);
            if (va == null) continue;
            for (const [sb, mb] of zb) {
              const vb = mb.get(id);
              if (vb != null) add(relation, sa, sb, va, vb);
            }
          }
        }
    }
    const table: Record<string, Record<string, [number, number]>> = {};
    for (const [k, a] of [...acc].sort(([x], [y]) => x.localeCompare(y))) {
      if (a.n < MIN_POOLED || !(a.xx > 0 && a.yy > 0)) continue;
      const [relation, key] = k.split("§") as [Relation, string];
      const [s1, s2] = key.split("|");
      if (relation === "same" && s1 === s2) continue;
      (table[relation] ??= {})[key] = [Math.round((a.xy / Math.sqrt(a.xx * a.yy)) * 1000) / 1000, a.n];
    }
    priors[league] = table;
  }
  return { priors, games };
}

// ---------------------------------------------------------------------------
// The backtest.

const roundHalf = (x: number) => Math.floor(x) + 0.5;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

interface Leg {
  p: number;
  over: boolean;
}
/** A leg on one game: line from the last 10 games, chance from the history model, and the result. */
function legFor(pl: Player, stat: string, gameIdx: number): Leg | null {
  const g = pl.logs[gameIdx]!;
  const actual = statValue(pl.league, stat, g);
  if (actual == null) return null;
  const mk = MINUTES[pl.league];
  const prior: number[] = [];
  const mins: number[] = [];
  for (let i = gameIdx - 1; i >= 0; i--) {
    const v = statValue(pl.league, stat, pl.logs[i]!);
    if (v == null) continue;
    prior.push(v);
    mins.push(mk ? (pl.logs[i]!.stats[mk] ?? NaN) : NaN);
  }
  if (prior.length < 10) return null;
  const line = roundHalf(median(prior.slice(0, 10)));
  if (line < 0.5) return null;
  const p = historyChance(prior, mk ? mins : null, line);
  if (p == null || p < 0.03 || p > 0.97) return null;
  return { p, over: actual > line };
}

const DESK = "desk (k by relation)";
const variants = ["independent", "pooled only", "pair only (k=30)", ...SHRINKS.map((k) => `blend k=${k}`), DESK];

interface Score {
  n: number;
  logLoss: number;
  /** By predicted lift over independence: [predicted both, independent both, happened, count]. */
  lift: [number, number, number, number][];
}
const LIFT_EDGES = [-0.04, -0.015, 0.015, 0.04];
const newScore = (): Score => ({ n: 0, logLoss: 0, lift: Array.from({ length: LIFT_EDGES.length + 1 }, () => [0, 0, 0, 0]) });

function add(s: Score, a: Leg, b: Leg, rho: number) {
  const p11 = rho === 0 ? a.p * b.p : bvn(normInv(a.p), normInv(b.p), rho);
  const probs: Record<string, number> = { "11": p11, "10": a.p - p11, "01": b.p - p11, "00": 1 - a.p - b.p + p11 };
  const pr = Math.max(1e-9, probs[`${a.over ? 1 : 0}${b.over ? 1 : 0}`]!);
  const both = a.over && b.over ? 1 : 0;
  s.n += 1;
  s.logLoss += -Math.log(pr);
  const lift = p11 - a.p * b.p;
  let bi = 0;
  while (bi < LIFT_EDGES.length && lift >= LIFT_EDGES[bi]!) bi++;
  const bucket = s.lift[bi]!;
  bucket[0] += p11;
  bucket[1] += a.p * b.p;
  bucket[2] += both;
  bucket[3] += 1;
}

const clampRho = (r: number) => Math.max(-RHO_LIMIT, Math.min(RHO_LIMIT, r));

const t0 = Date.now();
const players = loadPlayers();
const train = learnPriors(players, (e) => Date.parse(e.date) < CUTOFF);

const scores = new Map<string, Map<string, Score>>();
const scoreFor = (group: string, v: string) => {
  let g = scores.get(group);
  if (!g) scores.set(group, (g = new Map()));
  let s = g.get(v);
  if (!s) g.set(v, (s = newScore()));
  return s;
};

function score(league: ResearchLeague, relation: Relation, A: Player, ia: number, statA: string, B: Player, ib: number, statB: string) {
  const a = legFor(A, statA, ia);
  const b = legFor(B, statB, ib);
  if (!a || !b) return;
  const until = Date.parse(A.logs[ia]!.date);
  const { x, y } = sharedValues(league, { stat: statA, logs: A.logs }, { stat: statB, logs: B.logs }, relation, until);
  const r = x.length >= 4 ? spearman(x, y) : null;
  const shared = r == null ? null : { r, n: x.length };
  const prior = train.priors[league]?.[relation]?.[pairKey(statA, statB)]?.[0] ?? null;
  const rhos: Record<string, number> = {
    independent: 0,
    "pooled only": clampRho(prior ?? 0),
    "pair only (k=30)": shared ? clampRho((shared.n / (shared.n + 30)) * latentFromSpearman(shared.r)) : 0,
  };
  for (const k of SHRINKS) rhos[`blend k=${k}`] = blendRho(shared, prior, k).rho;
  rhos[DESK] = blendRho(shared, prior, SHRINK_GAMES[relation]).rho;
  for (const v of variants) {
    add(scoreFor(`${league} ${relation}`, v), a, b, rhos[v]!);
    add(scoreFor(`ALL ${relation}`, v), a, b, rhos[v]!);
  }
}

for (const league of LEAGUES) {
  const ps = players.filter((p) => p.league === league);
  const stats = EVAL_STATS[league];
  // Every test game's cached players, with each one's index into their own log.
  const byGame = new Map<string, { pl: Player; i: number }[]>();
  for (const pl of ps)
    pl.logs.forEach((e, i) => {
      if (Date.parse(e.date) >= CUTOFF) byGame.set(e.gameId!, [...(byGame.get(e.gameId!) ?? []), { pl, i }]);
    });
  for (const roster of byGame.values()) {
    for (let x = 0; x < roster.length; x++) {
      const A = roster[x]!;
      for (let s1 = 0; s1 < stats.length; s1++)
        for (let s2 = s1 + 1; s2 < stats.length; s2++) score(league, "same", A.pl, A.i, stats[s1]!, A.pl, A.i, stats[s2]!);
      for (let y = x + 1; y < roster.length; y++) {
        const B = roster[y]!;
        const ea = A.pl.logs[A.i]!;
        const eb = B.pl.logs[B.i]!;
        if (!ea.teamId || !eb.teamId) continue;
        const relation: Relation = ea.teamId === eb.teamId ? "teammates" : "opponents";
        for (const sa of stats) for (const sb of stats) score(league, relation, A.pl, A.i, sa, B.pl, B.i, sb);
      }
    }
  }
}

const fmt = (x: number, d = 1) => x.toFixed(d);
const cutoff = new Date(CUTOFF).toISOString().slice(0, 10);
console.log(
  `Players: ${players.length} (${LEAGUES.map((l) => `${l} ${players.filter((p) => p.league === l).length}`).join(", ")}) · pooled table from ${train.games} player-games before ${cutoff}, tested on games after · ${((Date.now() - t0) / 1000).toFixed(1)}s\n`,
);
const groups = [...scores.keys()].sort((a, b) => (a.startsWith("ALL") === b.startsWith("ALL") ? a.localeCompare(b) : a.startsWith("ALL") ? 1 : -1));
console.log("Joint log loss change vs independence (negative = better):");
console.log("".padEnd(18) + "pairs".padStart(8) + variants.slice(1).map((v) => v.padStart(18)).join(""));
for (const g of groups) {
  const m = scores.get(g)!;
  const base = m.get("independent")!;
  const cells = variants.slice(1).map((v) => {
    const s = m.get(v)!;
    return `${(((s.logLoss / s.n) / (base.logLoss / base.n) - 1) * 100).toFixed(2)}%`.padStart(18);
  });
  console.log(g.padEnd(18) + String(base.n).padStart(8) + cells.join(""));
}

const pick = process.argv.find((a) => a.startsWith("--variant="))?.split("=")[1] ?? DESK;
console.log(`\n"Both over" by predicted lift over independence · ${pick} (predicted / if independent / happened, count):`);
for (const g of groups) {
  const s = scores.get(g)!.get(pick);
  if (!s) continue;
  const rows = s.lift
    .map((b, i) => ({ b, label: i === 0 ? `< ${LIFT_EDGES[0]}` : i === LIFT_EDGES.length ? `≥ ${LIFT_EDGES.at(-1)}` : `${LIFT_EDGES[i - 1]}…${LIFT_EDGES[i]}` }))
    .filter(({ b }) => b[3] >= 100)
    .map(({ b, label }) => `${label}: ${fmt((b[0] / b[3]) * 100)}/${fmt((b[1] / b[3]) * 100)}/${fmt((b[2] / b[3]) * 100)}% (${b[3]})`);
  console.log(`  ${g.padEnd(16)} ${rows.join("  ")}`);
}

// The strongest pooled values, as a sanity check.
console.log("\nStrongest pooled correlations (trained table):");
for (const league of LEAGUES)
  for (const relation of ["same", "teammates", "opponents"] as Relation[]) {
    const t = Object.entries(train.priors[league]?.[relation] ?? {})
      .filter(([k]) => k.split("|").every((s) => EVAL_STATS[league].some((e) => canonStatKey(e) === s)))
      .sort((a, b) => Math.abs(b[1][0]) - Math.abs(a[1][0]))
      .slice(0, 4)
      .map(([k, [r, n]]) => `${k} ${r > 0 ? "+" : ""}${r.toFixed(2)} (${n})`);
    if (t.length) console.log(`  ${league} ${relation.padEnd(9)} ${t.join(" · ")}`);
  }

if (process.argv.includes("--write")) {
  const all = learnPriors(players, () => true);
  const out = path.join(root, "src", "lib", "correlation-priors.ts");
  const body = LEAGUES.map(
    (l) =>
      `  ${l}: {\n` +
      Object.entries(all.priors[l] ?? {})
        .map(([rel, t]) => `    ${rel}: {\n${Object.entries(t).map(([k, [r, n]]) => `      "${k}": [${r}, ${n}],`).join("\n")}\n    },`)
        .join("\n") +
      `\n  },`,
  ).join("\n");
  writeFileSync(
    out,
    `// Generated by \`npm run backtest:corr -- --write\`; edit the script, not this file.
// Pooled latent correlation of two stats in one game, over every pair of
// cached players with that relation: [rho, shared player-games].

/** Pooled latent correlation of two stats in one game: [rho, games], by league, relation and stat pair. */
export const CORRELATION_PRIORS: Record<string, Record<string, Record<string, [number, number]>>> = {
${body}
};

/** When the table was built, and from how many player-games. */
export const PRIORS_INFO = { built: ${JSON.stringify(new Date().toISOString().slice(0, 10))} as string | null, games: ${all.games} };
`,
  );
  console.log(`\nWrote ${path.relative(root, out)} from ${all.games} player-games.`);
}
