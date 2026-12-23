import "server-only";
import { setImmediate as breathe } from "node:timers/promises";
import { joinApps, judgeApps, type AppLine, type AppsSeen } from "@/lib/apps";
import type { ExtraIndex, PriceOptions } from "@/lib/extra-books";
import { propLineApps, refreshAppLines } from "@/lib/server/propline";

/**
 * What the other pick'em apps have worth playing, going by their lines as PropLine last had them. Worked out once
 * for each read: there are up to 3,000 lines, which takes the better part of a second.
 */

/** Lines judged before other requests get a turn. */
const AT_ONCE = 200;
/** Prices run out and games start, so it isn't kept longer than this. */
const KEEP_MS = 5 * 60_000;

let kept: { key: string; at: number; seen: Promise<AppsSeen> } | null = null;

/** Null when no lines were ever read. */
export async function appsSeen(index: ExtraIndex, opts: PriceOptions, now: number): Promise<AppsSeen | null> {
  const saved = await propLineApps();
  if (Object.keys(saved).length === 0) return null;
  const key = JSON.stringify([Object.entries(saved).map(([league, a]) => [league, a.at]), opts]);
  if (kept?.key !== key || now - kept.at > KEEP_MS) {
    const mine = { key, at: now, seen: judgeAll(Object.values(saved).flatMap((a) => a.lines), index, opts, now) };
    kept = mine;
    mine.seen.catch(() => {
      if (kept === mine) kept = null;
    });
  }
  return kept.seen;
}

/**
 * Someone has just opened a page, or is back on it: the apps' lines are read again in the leagues with a pick that's
 * good or close to it, and what's judged next goes by those.
 */
export async function lookAgain(): Promise<void> {
  const seen = await kept?.seen.catch(() => null);
  // Before anything was judged, a good one could be in any of them.
  await refreshAppLines(seen ? seen.picks.map((p) => p.league) : Object.keys(await propLineApps()));
}

async function judgeAll(lines: AppLine[], index: ExtraIndex, opts: PriceOptions, now: number): Promise<AppsSeen> {
  const got: AppsSeen[] = [];
  for (let i = 0; i < lines.length; i += AT_ONCE) {
    got.push(judgeApps(lines.slice(i, i + AT_ONCE), index, opts, now));
    await breathe();
  }
  return joinApps(got);
}
