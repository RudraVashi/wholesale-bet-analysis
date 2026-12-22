import "server-only";
import { readyToGrade, type GradeRequest } from "@/lib/grade";
import { researchLeague, researchLine, type GameLogEntry } from "@/lib/research";
import { listKeys, readJson, writeJson } from "@/lib/server/cache";
import { gradeWith, logsFor, logsKey } from "@/lib/server/grade";
import type { CloseAt } from "@/lib/learn";
import { chanceOf, gameDay, mergeRows, sheetChance, trackKey, type TrackDay, type TrackLine, type TrackResult } from "@/lib/track";
import type { CheatRow, CheatSheet } from "@/lib/types";

/**
 * Saved cheat-sheet prices, one file per game day (.cache/track-YYYY-MM-DD.json),
 * kept when the cache is cleared. Saving and grading run one at a time so two
 * requests never overwrite each other's changes.
 */

const PREFIX = "track-";
const keyFor = (day: string) => `${PREFIX}${day}`;
/** Lines graded per request, so one call stays quick. */
const GRADE_BATCH = 60;
/** A line still without a box score this long after its start is given up on. */
const GIVE_UP_AFTER = 3 * 24 * 3600_000;

let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

async function readDays(days: Iterable<string>): Promise<Record<string, TrackDay>> {
  const out: Record<string, TrackDay> = {};
  for (const d of days) out[d] = (await readJson<TrackDay>(keyFor(d))) ?? { day: d, lines: {} };
  return out;
}

const priced = (r: CheatRow) => r.fair != null && r.startsAt != null;

/** Saves fresh cheat-sheet prices. */
export function recordSheets(sheets: CheatSheet[]): Promise<void> {
  return serial(async () => {
    const needed = new Set<string>();
    for (const s of sheets) for (const r of s.rows) if (priced(r)) needed.add(gameDay(r.startsAt!));
    if (needed.size === 0) return;
    const days = await readDays(needed);
    const touched = new Set<string>();
    for (const s of sheets) {
      const at = new Date(Date.parse(s.pricesAsOf ?? "") || Date.parse(s.fetchedAt ?? "") || Date.now());
      for (const d of mergeRows(days, s.rows, at)) touched.add(d);
    }
    for (const d of touched) await writeJson(keyFor(d), days[d]);
  });
}

/**
 * The first saved price for each row and the price now, both as the chance of the row's side.
 * Like is set against like, so books joining or dropping out never reads as a move: a line the
 * extra books price against their own first price, when as many of them set it; a line only the
 * sheet prices against the sheet's.
 */
export async function openPrices(rows: CheatRow[]): Promise<Map<string, { fair: number; at: string; to: number }>> {
  const needed = new Set<string>();
  for (const r of rows) if (priced(r)) needed.add(gameDay(r.startsAt!));
  const out = new Map<string, { fair: number; at: string; to: number }>();
  for (const d of needed) {
    const day = await readJson<TrackDay>(keyFor(d));
    if (!day) continue;
    for (const r of rows) {
      if (!priced(r)) continue;
      const l = day.lines[trackKey(r)];
      if (!l) continue;
      let from: number | null;
      if (r.extra) from = l.first.extra !== undefined && l.first.extraBooks === r.extra.books.length ? chanceOf(l.first, r.side) : null;
      else from = sheetChance(l.first, r.side);
      if (from != null) out.set(l.key, { fair: from, at: l.first.at, to: r.fair! });
    }
  }
  return out;
}

/** Saved days, oldest first, from `since` (YYYY-MM-DD) on. */
export async function loadDays(since?: string): Promise<TrackDay[]> {
  const days = (await listKeys(PREFIX))
    .map((k) => k.slice(PREFIX.length))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && (!since || d >= since))
    .sort();
  const out: TrackDay[] = [];
  for (const d of days) {
    const day = await readJson<TrackDay>(keyFor(d));
    if (day) out.push(day);
  }
  return out;
}

/** What a night's finished games say about one saved line: where the books closed on it, and the player's number. */
export interface Finished {
  close: CloseAt | null;
  score: number | null;
}

/**
 * Saves where the books closed on one league's lines for one game day, and how each line did, so every
 * chance the desk gave is graded whether or not anyone opens the Track record. Returns the day's lines.
 */
export function saveFinished(day: string, league: string, of: (l: TrackLine) => Finished | null, now = Date.now()): Promise<TrackLine[]> {
  return serial(async () => {
    const d = (await readDays([day]))[day]!;
    const lines = Object.values(d.lines).filter((l) => l.league === league);
    for (const l of lines) {
      const f = of(l);
      l.close = f?.close ?? null;
      if (f?.score == null || l.result) continue;
      l.result = f.score > l.line ? "over" : f.score < l.line ? "under" : "push";
      l.actual = f.score;
      l.gradedAt = new Date(now).toISOString();
      delete l.note;
      delete l.skip;
    }
    if (lines.length) await writeJson(keyFor(day), d);
    return lines;
  });
}

/** Lines whose games should be over and that haven't been graded or given up on. */
export function gradable(l: TrackLine, now: number): boolean {
  return !l.result && !l.skip && researchLeague(l.league) != null && readyToGrade(l, now);
}

const RESULT: Record<"hit" | "miss" | "push" | "void", TrackResult> = { hit: "over", miss: "under", push: "push", void: "void" };

/** What the desk's history model said about More, from the player's games before this one. */
function historyBefore(r: GradeRequest, logs: GameLogEntry[]): TrackLine["hist"] {
  const rl = researchLeague(r.league);
  if (!rl || !Number.isFinite(Date.parse(r.startsAt ?? ""))) return null;
  const res = researchLine(rl, r.stat, r.line, logs, r.opponent, r.startsAt);
  return res.history != null ? { over: res.history, games: res.games } : null;
}

/**
 * Grades up to GRADE_BATCH waiting lines from ESPN box scores (free). The
 * ESPN calls happen outside the lock, so saving new prices isn't held up.
 */
export async function gradeWaiting(now = Date.now()): Promise<{ graded: number; left: number }> {
  const batch = (await loadDays())
    .flatMap((d) => Object.values(d.lines))
    .filter((l) => gradable(l, now))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const take = batch.slice(0, GRADE_BATCH);
  if (take.length === 0) return { graded: 0, left: 0 };

  // Graded as More, so a hit means the over won.
  const reqs = take.map((l) => ({ id: l.key, league: l.league, player: l.player, team: l.team, opponent: l.opponent, stat: l.stat, line: l.line, side: "over" as const, startsAt: l.startsAt }));
  const logs = await logsFor(reqs, now);
  const byKey = new Map(
    reqs.map((r) => {
      const got = logs.get(logsKey(r));
      return [r.id, { ...gradeWith(r, got, now), hist: Array.isArray(got) ? historyBefore(r, got) : null }];
    }),
  );

  let graded = 0;
  await serial(async () => {
    const days = await readDays(new Set(take.map((l) => gameDay(l.startsAt))));
    const touched = new Set<string>();
    for (const l of take) {
      const o = byKey.get(l.key);
      const day = gameDay(l.startsAt);
      const saved = days[day]?.lines[l.key];
      if (!o || !saved || saved.result) continue;
      if (o.result) {
        saved.result = RESULT[o.result];
        saved.actual = o.actual;
        saved.hist = o.hist;
        saved.gradedAt = new Date(now).toISOString();
        delete saved.note;
        graded++;
      } else {
        saved.note = o.note;
        if (!o.retry || now - Date.parse(l.startsAt) > GIVE_UP_AFTER) saved.skip = true;
      }
      touched.add(day);
    }
    for (const d of touched) await writeJson(keyFor(d), days[d]);
  });
  // Lines not tried in this call; ones that answered "not yet" wait for a later visit.
  return { graded, left: batch.length - take.length };
}
