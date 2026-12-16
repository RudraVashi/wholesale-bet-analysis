import type { PropRow } from "@/lib/types";

/**
 * When a price is too old to count. Player-prop prices move most in the last hours
 * before a game (injury news, lineups), so how long a price holds depends on how far
 * off the game is. Pure and client-safe.
 */

const MIN = 60_000;
const HOUR = 3600_000;

/**
 * How long a price read at `at` stays usable: a third of the time left before the game,
 * between 30 minutes and 3 hours. Morning prices for a night game hold; close to the start they don't.
 */
export function usableFor(at: number, startsAt: number | null): number {
  const left = startsAt != null && Number.isFinite(startsAt) ? startsAt - at : Infinity;
  return Math.min(3 * HOUR, Math.max(30 * MIN, left / 3));
}

/**
 * True while a number PrizePicks was last seen with at `seenAt` is taken as still up: at least an hour,
 * longer than a price. In the last four hours before a game it changes about 9 in 100 of them an hour
 * (690 lines watched Dec 10 to 16, 2026), and unlike a price you see the number again in the app.
 */
export function stillUp(seenAt: string | null | undefined, startsAt: string | null, now: number): boolean {
  const at = Date.parse(seenAt ?? "");
  if (!Number.isFinite(at)) return false;
  const start = Date.parse(startsAt ?? "");
  return now - at <= Math.max(HOUR, usableFor(at, Number.isFinite(start) ? start : null));
}

/** A game's start time and the time now: what a price's age is judged against. */
export interface FreshAt {
  now: number;
  startsAt: string | null;
}

/**
 * True while a price confirmed at `confirmedAt` still counts for a game. A price whose
 * confirmation time is unknown is left to its source's own stale flag.
 */
export function isCurrent(confirmedAt: string | null | undefined, fresh: FreshAt | undefined): boolean {
  if (!fresh) return true;
  const at = Date.parse(confirmedAt ?? "");
  if (!Number.isFinite(at)) return true;
  const start = Date.parse(fresh.startsAt ?? "");
  return fresh.now - at <= usableFor(at, Number.isFinite(start) ? start : null);
}

/** How much of its usable time a price has used up: 0 when just read, 1 when it stops counting. Null when its time is unknown. */
export function ageShare(at: string | null | undefined, startsAt: string | null, now: number): number | null {
  const t = Date.parse(at ?? "");
  if (!Number.isFinite(t)) return null;
  const start = Date.parse(startsAt ?? "");
  return Math.max(0, now - t) / usableFor(t, Number.isFinite(start) ? start : null);
}

/**
 * Prices with no confirmation time get the page's as-of time: the API flags a price stale
 * once its book hasn't been seen offering it for a while, so a price not flagged was current
 * then. Stale prices stay unknown.
 */
export function stampConfirmed(rows: PropRow[], asOf: string | null): PropRow[] {
  return rows.map((r) =>
    r.quotes.some((q) => q.confirmedAt === undefined)
      ? {
          ...r,
          quotes: r.quotes.map((q) => (q.confirmedAt === undefined ? { ...q, confirmedAt: q.stale ? null : asOf } : q)),
        }
      : r,
  );
}
