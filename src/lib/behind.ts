/**
 * Lines PrizePicks hasn't moved yet. Sportsbooks move a player's number, or the price on
 * it, as news and money come in; PrizePicks' line can sit where it was for a while. In 182
 * finished NBA, NFL and NHL games (Nov 26 to Dec 14 2026) the books' number moved a step or
 * more on 31% of props between their first price and the start. A line left at the old
 * number was then worth 57.7% or better 36% of the time, and those hit 64%.
 * Pure and client-safe.
 */
import { ago, timeOfDay } from "@/lib/format";
import type { OpenedPrice, Side } from "@/lib/types";

/** A chance this much better than at the open counts as a move, when the number itself stayed. */
export const PRICE_MOVE = 0.03;
/** A side the books put below this isn't worth flagging: half a point between two numbers is no news. */
export const MIN_CHANCE = 0.53;
/** PrizePicks' number seen this long before the books' prices may have moved since. */
const LINE_LAG_MS = 15 * 60_000;

export interface Behind {
  side: Side;
  /** "number": the books hang a better number for this side. "price": the same number, but their price moved toward it. */
  kind: "number" | "price";
  /** The number the books hang now. */
  number: number;
  /** The number they opened at, when they've moved this side's way since. */
  from: number | null;
  /** The chance of `side` at PrizePicks' number: when the books opened, and at their prices now. Null when their opening isn't known. */
  was: number | null;
  now: number | null;
}

export interface BehindInput {
  side: Side;
  /** The books' chance of `side` at PrizePicks' number. */
  chance: number;
  /** PrizePicks' number. */
  line: number;
  /** The number the books hang (see typicalNumber in pricing/fair). */
  number?: number | null;
  opened?: OpenedPrice | null;
}

/** How far the books have moved past PrizePicks' line on this side, or null when they haven't or it's worth little. */
export function behindOf({ side, chance, line, number, opened }: BehindInput): Behind | null {
  if (number == null || chance < MIN_CHANCE) return null;
  const toward = side === "over" ? 1 : -1;
  const ahead = (number - line) * toward;
  if (ahead < 0) return null;
  const at = (over: number) => (side === "over" ? over : 1 - over);
  const was = opened ? at(opened.over) : null;
  const now = opened ? at(opened.now) : null;
  if (ahead > 0) {
    return { side, kind: "number", number, from: opened && (number - opened.from) * toward > 0 ? opened.from : null, was, now };
  }
  return was != null && now != null && now - was >= PRICE_MOVE ? { side, kind: "price", number, from: null, was, now } : null;
}

/** The other way round: PrizePicks put its number up after the prices were read, so the books may well have followed since (see pricesSince in lib/extra-books). */
export const earlyStory = (since: string | null | undefined): string =>
  `This number was new${since ? ` at ${timeOfDay(since)}` : ""}, after the books' prices were read. When PrizePicks changes one the books have mostly moved too, so half of their lean counts until there are newer prices.`;

const sideWord = (s: Side) => (s === "over" ? "More" : "Less");

/** A few words for a badge. */
export function behindLabel(b: Behind): string {
  if (b.kind === "price") return `Books moved toward ${sideWord(b.side)}`;
  return b.from != null ? `Books moved ${b.from} → ${b.number}` : `Books at ${b.number}`;
}

/** True when PrizePicks' number was seen long enough before the books' prices that it may have moved since. */
export function lineLags(lineAsOf: string | null | undefined, pricesAsOf: string | null | undefined): boolean {
  const line = Date.parse(lineAsOf ?? "");
  const prices = Date.parse(pricesAsOf ?? "");
  return !Number.isFinite(line) || (Number.isFinite(prices) && prices - line > LINE_LAG_MS);
}

const points = (p: number) => `${(p * 100).toFixed(1)}%`;

/** What happened, in plain words, and whether PrizePicks' number needs checking first. */
export function behindStory(
  b: Behind,
  x: { line: number; lineAsOf: string | null | undefined; pricesAsOf: string | null | undefined; now: number },
): { text: string; check: string | null } {
  const word = sideWord(b.side);
  const seen = Date.parse(x.lineAsOf ?? "");
  const age = Number.isFinite(seen) && x.now ? ago(Math.max(0, Math.round((x.now - seen) / 1000))) : null;
  const still = `PrizePicks had ${x.line}${age ? ` when it was last read ${age}` : ""}`;
  const worth =
    b.was != null && b.now != null && b.now - b.was >= 0.01
      ? ` ${word} ${x.line} was worth ${points(b.was)} when they opened and ${points(b.now)} at their prices now.`
      : "";
  const text =
    b.kind === "price"
      ? `The books still hang ${b.number}, but their price has moved toward ${word}.${worth}`
      : b.from != null
        ? `The books opened at ${b.from} and now hang ${b.number}. ${still}.${worth}`
        : `The books hang ${b.number}. ${still}.${worth}`;
  const check =
    b.kind === "number" && lineLags(x.lineAsOf, x.pricesAsOf)
      ? `PrizePicks' number was read before the books' latest prices, so it may have moved too. Check the app still shows ${x.line}.`
      : null;
  return { text, check };
}
