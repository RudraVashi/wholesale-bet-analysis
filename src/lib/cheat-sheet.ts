import { gameDay } from "@/lib/format";
import { crossedLines } from "@/lib/pricing/ladder";
import { spreadFor, type SpreadTuning } from "@/lib/pricing/move";
import { isExchange, tradesProps, type CheatRow, type Side, type Tier } from "@/lib/types";

/**
 * The API's free public cheat sheet. Keyless, costs no credits, refreshed
 * every 10 minutes. It lists the top props per sport, not the whole board.
 */

export const CHEAT_SPORTS = ["nba", "nfl", "nhl", "cfb", "cbb", "soccer", "tennis", "mlb"] as const;
export const CHEAT_SOURCE_URL = "https://prizepicksapi.com/prizepicks-plays-today";
export const CHEAT_ATTRIBUTION = "PrizePicks API free cheat sheet";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim().length > 0 ? v.trim() : null);

function tierOf(v: unknown): Tier {
  return v === "standard" || v === "goblin" || v === "demon" ? v : "unknown";
}

function sideOf(v: unknown): Side | null {
  if (v === "more" || v === "over") return "over";
  if (v === "less" || v === "under") return "under";
  return null;
}

/**
 * Whether a chance from the sheet leans on prices nobody trades at, so it can't be used. The sheet
 * averages its sources, Polymarket's untraded midpoint included (see tradesProps): on Dec 16 2026
 * the chances with it among them sat 5.8 points from the sportsbooks', mostly low, and 2.0 with its
 * part taken out. A goblin's or demon's chance counts in full, so any of it rules the chance out; a
 * standard line's counts for a quarter of its lean, so only one with nothing else behind it goes.
 */
export function leansOnUntraded(tier: Tier, books: string[]): boolean {
  if (books.length === 0) return false;
  return tier === "standard" ? !books.some(tradesProps) : !books.every(tradesProps);
}

export function normalizeCheatRow(r: Record<string, unknown>): CheatRow | null {
  const player = str(r.player);
  const stat = str(r.stat);
  const line = num(r.line);
  const side = sideOf(r.side);
  const league = str(r.league);
  if (!player || !stat || line == null || !side || !league) return null;
  const books = (str(r.books) ?? "").split("|").map((b) => b.trim()).filter(Boolean);
  const tier = tierOf(r.tier);
  const given = num(r.fair_probability);
  const fair = given != null && given > 0 && given < 1 ? given : null;
  // An exchange nobody has traded on sits at exactly 50/50, which says nothing about the pick either.
  const untraded = fair === 0.5 && books.length > 0 && books.every(isExchange);
  const thin = fair != null && (untraded || leansOnUntraded(tier, books));
  return {
    section: str(r.section) ?? "unknown",
    adjustedPayout: typeof r.adjusted_payout === "boolean" ? r.adjusted_payout : null,
    league,
    player,
    team: str(r.team),
    opponent: str(r.opponent),
    startsAt: str(r.starts_at),
    stat,
    line,
    tier,
    side,
    fair: thin ? null : fair,
    books,
    ...(thin ? { unused: "thin" as const } : {}),
  };
}

/** When the list first had each prop's number. */
export type FirstSeen = Record<string, { line: number; at: string; startsAt: string }>;

/**
 * Dates each standard line by when the list first had its number: `at`, when that's now. The list shows 25 lines
 * of a kind and they come and go, so every one it has had is remembered until its game starts.
 */
export function dated(rows: CheatRow[], had: FirstSeen, at: string): { rows: CheatRow[]; seen: FirstSeen } {
  const seen: FirstSeen = Object.fromEntries(Object.entries(had).filter(([, s]) => Date.parse(s.startsAt) > Date.parse(at)));
  return {
    rows: rows.map((r) => {
      if (r.tier !== "standard" || !r.startsAt) return r;
      const key = `${r.league}|${r.player}|${r.stat}|${gameDay(r.startsAt)}`;
      const since = seen[key]?.line === r.line ? seen[key].at : at;
      seen[key] = { line: r.line, at: since, startsAt: r.startsAt };
      return { ...r, since };
    }),
    seen,
  };
}

/** Why a chance for a line isn't used, for the pages that would have shown it. */
export const UNUSED_WHY: Record<NonNullable<CheatRow["unused"]>, string> = {
  thin: "The cheat sheet gives a chance here, but it leans on an exchange where almost nobody trades this, so the desk doesn't use it.",
  order: "The price at this number can't be right next to a better-backed one at another of this player's numbers, so the desk doesn't use it.",
};

/** A row whose price isn't used after all, with nothing left of it. */
export const withoutPrice = (r: CheatRow): CheatRow => ({
  ...r,
  fair: null,
  unused: "order",
  basis: undefined,
  counted: undefined,
  se: undefined,
  extra: undefined,
  sheetFair: undefined,
  pricesAsOf: undefined,
});

/**
 * One sheet's priced rows, with any price that can't be right next to a better-backed one at
 * another of the player's numbers taken off (see pricing/ladder): an easier number is never
 * rated less likely than a harder one.
 */
export function settleSheet(rows: CheatRow[], tuning?: SpreadTuning | null): CheatRow[] {
  const crossed = crossedLines(rows, {
    at: (r) => r,
    rung: (r) => {
      if (r.fair == null) return null;
      const p = r.counted ?? r.fair;
      return { line: r.line, over: r.side === "over" ? p : 1 - p, books: r.books, basis: r.basis ?? "sheet", standard: r.tier === "standard" };
    },
    spread: (r) => spreadFor(r.league, r.stat, tuning),
  });
  return crossed.size ? rows.map((r) => (crossed.has(r) ? withoutPrice(r) : r)) : rows;
}
