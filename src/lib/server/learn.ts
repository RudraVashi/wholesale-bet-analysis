import "server-only";
import { playerKey, type FinishedProp, type PriceOptions } from "@/lib/extra-books";
import {
  closeAt,
  gamesIn,
  LEARN_LEAGUES,
  learnedKey,
  lessonsOf,
  tuningOf,
  type Learned,
  type Tuning,
} from "@/lib/learn";
import { canonStatKey } from "@/lib/research";
import { readJson, withLock, writeJson } from "@/lib/server/cache";
import { extraBooksConfigured, finishedProps, readFinishedDay } from "@/lib/server/extra-books";
import { syncedSettings } from "@/lib/server/sync-store";
import { loadDays, saveFinished } from "@/lib/server/track";
import { gameDay, type TrackLine } from "@/lib/track";

/**
 * The nightly lesson. Once a game day is over, its finished games are read from
 * SportsGameOdds (one unit of the monthly allowance per game) for every league the desk
 * tracked that day. Tracked lines get the books' closing price and the player's number, so
 * every chance the desk gave is graded, and the day's results adjust how the desk prices
 * (see lib/learn). It runs by itself, page open or not, at most once an hour; a night it
 * misses is read the next time, up to a week back.
 */

/** Kept when the cache is cleared, like everything named books-*: it came out of the monthly allowance. */
const KEY = "books-learned";
const LOOK_BACK_MS = 7 * 86_400_000;
/** A game day counts as over from 5 AM Eastern the next morning. */
const DAY_OVER_MS = 5 * 3600_000;
const RUN_EVERY_MS = 3600_000;
/** A day that comes back without a finished game is tried this many times, an hour apart. */
const MAX_EMPTY = 3;

interface Saved extends Learned {
  /** Days that came back empty, and how often. */
  empty?: Record<string, number>;
}

async function read(): Promise<Saved> {
  const s = await readJson<Saved>(KEY);
  return s?.days ? s : { days: {} };
}

export const readLearned = (): Promise<Learned> => read();

/** What results have taught the desk so far (the shipped values until then). */
export async function readTuning(): Promise<Tuning> {
  return tuningOf(await read());
}

/** How the desk prices: your weights, de-vig method and switches as last synced from your devices, plus what it has learned. */
export async function priceOptions(): Promise<PriceOptions> {
  const [s, tuning] = await Promise.all([syncedSettings(), readTuning()]);
  return {
    weights: s.bookWeights,
    method: s.devigMethod,
    allowInterpolation: s.allowInterpolation,
    spreads: tuning.spreads,
    sheetLean: tuning.sheetLean,
    fades: tuning.fades,
  };
}

const propId = (player: string, stat: string) => `${playerKey(player)}|${canonStatKey(stat)}`;

/**
 * Reads and learns from every finished day that's waiting, as far as the day's allowance goes, and goes over
 * the ones on file again when there's something new to learn from them.
 * False when another program was reading, so it's worth trying again soon.
 */
async function run(now: number): Promise<boolean> {
  const saved = await read();
  const days = (await loadDays(gameDay(new Date(now - LOOK_BACK_MS).toISOString()))).filter(
    (d) => d.day < gameDay(new Date(now - DAY_OVER_MS).toISOString()),
  );
  // Why the days that aren't on file have to wait, once one does.
  let waits: "busy" | "other" | null = null;
  // Newest first: with a tight allowance, last night's games matter most.
  for (const d of days.reverse()) {
    for (const league of LEARN_LEAGUES) {
      const key = learnedKey(league, d.day);
      const lines = Object.values(d.lines).filter((l) => l.league === league);
      if ((saved.empty?.[key] ?? 0) >= MAX_EMPTY || lines.length === 0) continue;
      const had = saved.days[key];
      if (had?.fade && had.plain) continue;
      // A day learned before the desk took all of today's lessons is gone over again while its games are on file: that's free.
      if ((had || waits) && !(await finishedProps(league, d.day))) continue;
      const got = await readFinishedDay(league, d.day, Math.max(gamesIn(lines), 8));
      // Out of room, or the source is down: the others that have to be read wait too.
      if (got.status !== "read") {
        waits = got.status === "busy" ? "busy" : "other";
        continue;
      }
      if (got.games === 0) {
        saved.empty = { ...saved.empty, [key]: (saved.empty?.[key] ?? 0) + 1 };
        await writeJson(KEY, saved);
        continue;
      }
      const opts = await priceOptions();
      const closes = new Map<string, FinishedProp>(got.props.map((p) => [propId(p.player, p.stat), p]));
      const finished = (l: TrackLine) => {
        const p = closes.get(propId(l.player, l.stat));
        return p ? { close: closeAt(p, l.line, opts), score: p.score } : null;
      };
      const graded = await saveFinished(d.day, league, finished);
      saved.days[key] = lessonsOf(league, d.day, got.games, got.props, graded, new Date(now).toISOString());
      await writeJson(KEY, saved);
    }
  }
  return waits !== "busy";
}

let lastRun = 0;
let running: Promise<void> | null = null;

/** Starts the nightly lesson when it's due. Safe to call on every request. */
export function learnFromFinished(now = Date.now()): Promise<void> {
  if (running) return running;
  if (!extraBooksConfigured() || now - lastRun < RUN_EVERY_MS) return Promise.resolve();
  lastRun = now;
  // One run at a time across processes too: two at once would pay for the same games twice.
  running = withLock("books-learn", 30 * 60_000, () => run(now))
    .then(
      (finished) => {
        // Nothing was read, so the hour's wait doesn't apply: the next request tries again.
        if (finished === false) lastRun = 0;
      },
      () => undefined,
    )
    .finally(() => {
      running = null;
    });
  return running;
}
