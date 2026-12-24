import { countedOf, gameKey, normName, wasGood, type PickCandidate } from "@/lib/pick";
import type { CheatRow, PropRow } from "@/lib/types";

/**
 * PrizePicks' numbers as the desk last saw them, line by line. A bought page is a snapshot, and some of
 * its numbers change within the hour. What the desk learns later (a number read again before an entry is
 * shown, or seen on the free list) is kept here and laid over every saved copy of the line, with what the
 * pick was worth at the time: that tells a line PrizePicks left behind from one it has probably moved
 * since (see numberHolds in lib/pick). Pure: lib/server/readings keeps them.
 */

const MIN = 60_000;

export interface Reading {
  /** When PrizePicks was last seen with this number. */
  at: string;
  line: number;
  /** When PrizePicks put the number up, when that's known. */
  since?: string;
  /** The chance counted for More then; null when nothing priced it. */
  was: number | null;
  /** The sides offered. */
  more: boolean;
  less: boolean;
  /** PrizePicks took the line down. */
  gone?: boolean;
  /** Its game's start, to know when to forget it. */
  startsAt: string | null;
}

/** By the line's id. */
export type Readings = Record<string, Reading>;

const time = (iso: string | null | undefined) => {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) ? t : 0;
};

/** Saved lines with what has been seen of them since. A copy newer than the last reading stays as it is. */
export function withReadings(rows: PropRow[], readings: Readings): PropRow[] {
  return rows.flatMap((r) => {
    const seen = readings[r.id];
    if (!seen || time(r.observedAt) > time(seen.at)) return [r];
    if (seen.gone) return [];
    // A number that's still up went up before it was first seen; only a page with its own prices is dated by those.
    const since = seen.since ?? (seen.line !== r.line ? seen.at : (r.since ?? (r.quotes.length ? null : r.observedAt)));
    return [
      {
        ...r,
        line: seen.line,
        observedAt: seen.at,
        ...(since ? { since } : {}),
        was: seen.was,
        canMore: seen.more,
        canLess: seen.less,
        // The API's own chances are for the number it sent.
        ...(seen.line === r.line ? {} : { api: { noVig: null, novigFair: null } }),
      },
    ];
  });
}

/** The same for the free list and the board's lines: a number asked for again before an entry was shown. `listedAt`: when the list saw its own. */
export function sheetWithReadings(rows: CheatRow[], readings: Readings, listedAt: string | null): CheatRow[] {
  return rows.flatMap((r) => {
    const seen = r.id ? readings[r.id] : undefined;
    if (!seen || time(r.seenAt ?? listedAt) >= time(seen.at)) return [r];
    if (seen.gone) return [];
    const sides: CheatRow["sides"] = [...(seen.more ? (["over"] as const) : []), ...(seen.less ? (["under"] as const) : [])];
    // What the list says it's worth is for the number it had.
    const since = seen.since ?? (seen.line === r.line ? r.since : seen.at);
    return [{ ...r, seenAt: seen.at, sides, ...(since ? { since } : {}), ...(seen.line === r.line ? {} : { line: seen.line, fair: null, books: [] }) }];
  });
}

type Prop = Pick<PropRow, "league" | "player" | "stat" | "team" | "opponent" | "startsAt">;
const propOf = (p: Prop) => `${p.league.toUpperCase()}|${normName(p.player)}|${normName(p.stat)}|${gameKey(p.team, p.opponent, p.startsAt, p.player)}`;

/** What each line was worth at the desk's last few looks, by worthKey: when, and the chance counted for More. */
export type Worths = Record<string, [at: number, more: number][]>;

const WORTHS_KEEP_MS = 60 * MIN;
/** A look right after a number was read still says what it was worth then. */
const RIGHT_AFTER_MS = 3 * MIN;

export const worthKey = (p: Prop & Pick<PropRow, "line">): string => `${propOf(p)}|${p.line}`;

/** Adds a look, and drops what's over an hour old. Prices from before a number went up don't say what it was worth. */
export function withWorths(worths: Worths, candidates: PickCandidate[], now: number): Worths {
  const out: Worths = {};
  for (const [key, looks] of Object.entries(worths)) {
    const kept = looks.filter(([at]) => now - at <= WORTHS_KEEP_MS && now - at > RIGHT_AFTER_MS);
    if (kept.length) out[key] = kept;
  }
  const added = new Set<string>();
  for (const c of candidates) {
    const key = worthKey(c);
    // Both sides of a line say the same.
    if (c.early || added.has(key)) continue;
    added.add(key);
    const p = countedOf(c);
    (out[key] ??= []).push([now, Number((c.side === "over" ? p : 1 - p).toFixed(4))]);
  }
  return out;
}

/**
 * What a line was worth when PrizePicks was seen with its number: the chance of More at the last look by
 * then. The free list runs 5 to 25 minutes behind, so that's an earlier look than this one. Null when there was none.
 */
export function worthWhenSeen(worths: Worths, key: string, seenAt: string | null | undefined): number | null {
  const by = time(seenAt) + RIGHT_AFTER_MS;
  return worths[key]?.findLast(([at]) => at <= by)?.[1] ?? null;
}

/**
 * What a look adds about the saved lines, from every line as judged in it (`worths` has this look too):
 * the number is still up and what it was worth, or PrizePicks has another one. The free list says so at
 * no cost, and forgets it as soon as the line drops off it.
 */
export function newReadings(rows: PropRow[], candidates: PickCandidate[], readings: Readings, worths: Worths, now: number): Readings {
  const latest = new Map<string, PickCandidate>();
  for (const c of candidates) {
    const prev = latest.get(propOf(c));
    if (!prev || time(c.lineAsOf) > time(prev.lineAsOf)) latest.set(propOf(c), c);
  }
  const out: Readings = {};
  for (const r of rows) {
    if (r.tier !== "standard" || time(r.startsAt) <= now) continue;
    const c = latest.get(propOf(r));
    if (!c) continue;
    const at = time(c.lineAsOf);
    const was = worthWhenSeen(worths, worthKey(c), c.lineAsOf);
    // A number seen again says nothing new without what it was worth: an earlier reading may know.
    if (c.line === r.line ? was == null || at < time(r.observedAt) : at <= time(r.observedAt)) continue;
    const had = readings[r.id];
    if (had && time(had.at) >= at && (had.was != null || was == null)) continue;
    out[r.id] = {
      at: c.lineAsOf!,
      line: c.line,
      was,
      more: r.canMore,
      less: r.canLess,
      startsAt: r.startsAt,
      ...(c.since ? { since: c.since } : {}),
    };
  }
  return out;
}

/** PrizePicks' own id for a pick's line. The free list gives none. */
export const lineId = (c: Pick<PickCandidate, "rowId">): string | null => /^pp_(\w+)$/.exec(c.rowId ?? "")?.[1] ?? null;

/** Just under the time between two looks of the check before games: a number from an earlier one gets read again. */
const JUST_READ_MS = 8 * MIN;

/**
 * Whether a pick's number can go in an entry as it is: read moments ago, or confirmed for one before
 * (`sure`, by the pick's line). One that only the free list has can't be asked for: the list has to have
 * seen it since the pick was good, which takes a look or two. `canRead`: there's a credit to read a number
 * with. Without one, a bought line's has to do as it was last seen.
 */
export function settledBy(sure: Iterable<string>, now: number, canRead = true): (c: PickCandidate) => boolean {
  const had = new Set(sure);
  return (c) => had.has(c.propKey) || (lineId(c) == null ? wasGood(c) : !canRead || now - time(c.lineAsOf) <= JUST_READ_MS);
}

/**
 * A link that opens PrizePicks with picks filled in, in the form its own shared lineups use. Nothing is
 * entered: you see each number as it is now, and the payout. `missing`: picks it can't fill in, because
 * only the free list has them. Null when it can't fill in any.
 */
export function lineupLink<T extends Pick<PickCandidate, "rowId" | "side" | "line">>(picks: T[]): { url: string; missing: T[] } | null {
  const ids = picks.map(lineId);
  const filled = picks.flatMap((c, i) => (ids[i] ? [`${ids[i]}-${c.side === "over" ? "o" : "u"}-${c.line}`] : []));
  return filled.length ? { url: `https://app.prizepicks.com/?projections=${filled.join(",")}`, missing: picks.filter((_, i) => !ids[i]) } : null;
}
