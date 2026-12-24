import { gameDay } from "@/lib/format";
import type { LedgerBet, PropRef } from "@/lib/ledger";
import { countedOf, normName, type PickCandidate, type RelatedSide, type SideShown, type SideTaken } from "@/lib/pick";
import type { Judged, Verdict } from "@/lib/plain";
import { sharePart } from "@/lib/research";
import type { Side } from "@/lib/types";

/**
 * Which side of each player's stat the desk has been showing, and which side you're on. Someone who takes Less
 * at noon mustn't find More there at five without a word, so the desk remembers what it put in front of you and
 * keeps to it (see sideToShow in lib/pick). Pure: lib/server/shown keeps it.
 */

/** From here up a pick reads as 52 in 100 or more, and people play those. Under it the side can still turn. */
export const SHOWN_FROM = 0.515;
/** From here up it read as 55 in 100 or more, near the top of the page. Under that, few will have played it. */
const NEAR_TOP = 0.545;
/** A chance has to beat the best one kept by this much to be worth writing down. */
const BETTER_BY = 0.005;
/** The same game, though its start was moved. Two tennis matches in a day are further apart. */
const SAME_GAME_MS = 4 * 3_600_000;

export type Shown = Record<string, NonNullable<PickCandidate["shown"]> & { startsAt: string | null; stat?: string }>;
export type Yours = Map<string, SideTaken & { startsAt: string | null; who: string | null; stat: string }>;

/** A player's stat on a game day, whatever the number. Not every source names the teams. */
const keyOf = (p: Pick<PropRef, "league" | "player" | "stat" | "startsAt">): string | null =>
  p.startsAt ? `${p.league.toUpperCase()}|${normName(p.player)}|${normName(p.stat)}|${gameDay(p.startsAt)}` : null;
/** A player on a game day, whatever the stat. */
const whoOf = (p: Pick<PropRef, "league" | "player" | "startsAt">): string | null => (p.startsAt ? `${p.league.toUpperCase()}|${normName(p.player)}|${gameDay(p.startsAt)}` : null);
const sameGame = (a: { startsAt: string | null }, b: { startsAt: string | null }) => Math.abs(Date.parse(a.startsAt ?? "") - Date.parse(b.startsAt ?? "")) <= SAME_GAME_MS;

/** Verdicts that come with a chance next to the pick. */
const SAYS: ReadonlySet<Verdict> = new Set<Verdict>(["play", "check", "trio", "number", "skip"]);

/** Adds what a look puts in front of you. Null when that's nothing new. */
export function noteShown(shown: Shown, judged: Pick<Judged, "c" | "verdict">[], now: number): Shown | null {
  const at = new Date(now).toISOString();
  let out: Shown | null = null;
  for (const { c, verdict } of judged) {
    const key = keyOf(c);
    const p = Number(countedOf(c).toFixed(4));
    if (!key || p < SHOWN_FROM || !SAYS.has(verdict)) continue;
    const kept = (out ?? shown)[key];
    const had = kept && sameGame(kept, c) ? kept : null;
    if (had?.side === c.side && p < had.p + BETTER_BY) continue;
    const before: SideShown | undefined = !had || had.side === c.side ? had?.before : { side: had.side, p: had.p, at: had.at, line: had.line };
    (out ??= { ...shown })[key] = { side: c.side, p, at, line: c.line, startsAt: c.startsAt, stat: c.stat, ...(before ? { before } : {}) };
  }
  return out;
}

/** What you're on: the picks on your slip, and those in the entries you saved that are still open. A saved one says more than the slip. */
export function picksOfYours(slip: PropRef[], bets: Pick<LedgerBet, "legs" | "result">[]): Yours {
  const out: Yours = new Map();
  const add = (p: PropRef, played: boolean) => {
    const key = keyOf(p);
    if (key) out.set(key, { side: p.side, line: p.line, played, startsAt: p.startsAt, who: whoOf(p), stat: p.stat });
  };
  for (const l of slip) add(l, false);
  for (const b of bets) if (b.result === "open") for (const l of b.legs ?? []) if (l.prop) add(l.prop, true);
  return out;
}

/** Whether it's the other side of something you're on. Taking both mostly cancels out, so another app's pick like that is left out. */
export function against(p: Pick<PropRef, "league" | "player" | "stat" | "side" | "startsAt">, yours: Yours): boolean {
  const key = keyOf(p);
  const mine = key ? yours.get(key) : undefined;
  return mine != null && sameGame(mine, p) && mine.side !== p.side;
}

/**
 * Whether a player is in an entry you've played today. What to play next leaves them out: two entries with the same
 * player mostly win and lose together, and PrizePicks takes a discount in one entry only.
 */
export function playedBy(yours: Yours): (p: Pick<PropRef, "league" | "player" | "startsAt">) => boolean {
  const on = new Set([...yours.values()].filter((y) => y.played).map((y) => y.who));
  return (p) => on.size > 0 && on.has(whoOf(p));
}

/** What was near the top of the page and what's yours, by player and game day. */
type OfPlayer = Map<string, { key: string; side: Side; startsAt: string | null; is: RelatedSide }[]>;
function byPlayer(shown: Shown | undefined, yours: Yours): OfPlayer {
  const out: OfPlayer = new Map();
  const add = (key: string, side: Side, startsAt: string | null, is: RelatedSide) => out.set(playerOf(key), [...(out.get(playerOf(key)) ?? []), { key, side, startsAt, is }]);
  // Yours first: that says more than what was shown.
  for (const [key, { side, line, stat, played, startsAt }] of yours) add(key, side, startsAt, { stat, line, mine: { played } });
  for (const [key, was] of Object.entries(shown ?? {})) {
    const { stat, startsAt } = was;
    if (stat) for (const s of [was, was.before]) if (s && s.p >= NEAR_TOP) add(key, s.side, startsAt, { stat, line: s.line, said: { p: s.p, at: s.at } });
  }
  return out;
}
/** The player and the day out of a stat's key. */
function playerOf(key: string): string {
  const [league, player, , day] = key.split("|");
  return `${league}|${player}|${day}`;
}

/** The best of the player's related stats on each side, yours before what was only shown. */
function relatedTo(c: PickCandidate, key: string, all: OfPlayer): PickCandidate["related"] {
  const out: NonNullable<PickCandidate["related"]> = {};
  for (const { key: of, side, startsAt, is } of all.get(playerOf(key)) ?? []) {
    const had = out[side];
    if (of === key || !sharePart(c.league, c.stat, is.stat) || !sameGame({ startsAt }, c)) continue;
    if (!had || (!had.mine && (is.said?.p ?? 0) > (had.said?.p ?? 0))) out[side] = is;
  }
  return out.over || out.under ? out : undefined;
}

/** Lines with the side the desk has been showing and the one you're on, where there is one, and the same of related stats. */
export function withSides<T extends PickCandidate>(candidates: T[], shown: Shown | undefined, yours: Yours): T[] {
  const all = byPlayer(shown, yours);
  return candidates.map((c) => {
    const key = keyOf(c);
    if (!key) return c;
    const [was, mine, related] = [shown?.[key], yours.get(key), relatedTo(c, key, all)];
    const [kept, taken] = [was && sameGame(was, c), mine && sameGame(mine, c)];
    return kept || taken || related ? { ...c, ...(kept ? { shown: was } : {}), ...(taken ? { mine } : {}), ...(related ? { related } : {}) } : c;
  });
}
