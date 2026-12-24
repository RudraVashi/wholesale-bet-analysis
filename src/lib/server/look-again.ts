import "server-only";
import { gamesOf } from "@/lib/full-board";
import { appLinesAgain } from "@/lib/server/apps";
import { bestNow } from "@/lib/server/judge";
import { propLineBoard, propLineOn, refreshGames } from "@/lib/server/propline";

/**
 * Someone has just opened a page, or is back on it from an app. The apps move a good number within minutes, and what
 * the desk last read is up to five minutes old: of 627 good PrizePicks numbers in 424 NBA games, 36 in 100 were gone
 * within three minutes (see lib/tested). So before the page gets its answer, the games of the best picks are read
 * again, with the sportsbooks' prices, and the other apps' lines where they have picks.
 */

/** A page waits this long at most. What comes in later is saved all the same. */
const WAIT_MS = 4_000;

/** Resolves to true when it isn't all in yet: the page is to ask once more. */
export async function lookAgain(): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<boolean>((done) => {
    timer = setTimeout(done, WAIT_MS, true);
  });
  // A read that fails costs the page nothing: it shows what was read before.
  const all = Promise.allSettled([gamesAgain(), appLinesAgain()]).then(() => false);
  return Promise.race([all, late]).finally(() => clearTimeout(timer));
}

async function gamesAgain(): Promise<void> {
  const now = Date.now();
  if (!(await propLineOn(now))) return;
  await refreshGames(gamesOf(await bestNow(now), await propLineBoard(), now));
}
