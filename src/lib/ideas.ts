import { extraFair, findPrices, type ExtraIndex, type PriceOptions } from "@/lib/extra-books";
import { WORTH } from "@/lib/pick";
import { isGood, type Bars, type Judged } from "@/lib/plain";
import { spreadFor } from "@/lib/pricing/move";
import { logit } from "@/lib/pricing/odds";

/**
 * Ideas that run next to the rules without touching a pick you see. The rules are locked while the desk finds out how
 * good they are (see LOCK), so an idea waits here: every night's price log is gone over again as if it had been the
 * rule (see lib/scorebook), and it has to pass a bar set before its first night, on nights nobody had seen when it was
 * thought up. That's what tells an idea that works from one that happened to. Pure.
 */

/** The rules in use aren't changed before this many of their picks have been scored. Fixing something broken isn't a change of rules. */
export const LOCK = { rules: 4, since: "2026-12-22", picks: 200 } as const;

export interface Idea {
  id: string;
  /** As it's called on the Track record page. */
  name: string;
  why: string;
  /** The first game day that counts for it: the day after it was written down. */
  since: string;
  /**
   * `fewer`: it leaves out some of the rules' picks, so the ones it keeps have to be better than the ones it doesn't.
   * `more`: it adds to them, so the ones it adds have to be good enough by themselves.
   */
  kind: "fewer" | "more";
  /** Whether it would play a line. */
  takes(j: Judged, x: Seen): boolean;
}

/** What an idea may look at besides the line. */
export interface Seen {
  bars: Bars;
  /** The line has been good for two looks in a row. */
  stood: boolean;
  /** Every sportsbook's price, and how the desk reads them. */
  index: ExtraIndex;
  opts: PriceOptions;
}

/** How often a line's player goes over by some of the sportsbooks alone. Null when none of them has a price. */
const overBy = ({ c }: Judged, { index, opts }: Seen, has: (book: string) => boolean): number | null =>
  extraFair(findPrices(index, c).filter((p) => has(p.book)), c.line, { ...opts, spread: spreadFor(c.league, c.stat, opts.spreads) })?.over ?? null;

/** How far apart the sportsbooks are on a line: how much their own chances vary, in log-odds: 0.04 is a point. */
export function apart(j: Judged, seen: Seen): number {
  const said = j.c.books.flatMap((book) => overBy(j, seen, (b) => b === book) ?? []).map(logit);
  const mean = said.reduce((s, y) => s + y, 0) / said.length;
  return Math.sqrt(said.reduce((s, y) => s + (y - mean) ** 2, 0) / said.length);
}
/** Half of the better-looking lines were closer than this on Dec 23, 2026. */
const CLOSE = 0.055;

/** Pinnacle takes big bets from people who win, and at the exchanges bettors set the prices themselves. */
const SHARP: ReadonlySet<string> = new Set(["pinnacle", "novig", "prophetx"]);
/** How often a pick hits by those prices alone. Null when none of them has one. */
export function sharpChance(j: Judged, seen: Seen): number | null {
  const over = overBy(j, seen, (b) => SHARP.has(b));
  return over == null ? null : j.c.side === "over" ? over : 1 - over;
}

/**
 * The bar, set on Dec 23, 2026, before the first night: this many picks scored, with the closing prices this many
 * errors apart. Five ideas at once make a lucky one likelier, so it's more than the usual two. `better`: how much more
 * the kept picks have to be worth by the start than those left out, in points.
 */
export const BAR = { picks: 200, least: 40, errors: 2.4, better: 0.01 } as const;

const START = "2026-12-24";

export const IDEAS: Idea[] = [
  {
    id: "stood",
    name: "Wait until a pick has been good twice in a row",
    why: "A third of the good numbers are gone within 3 minutes. The ones still there might be the real ones, or the ones PrizePicks knows better about.",
    since: START,
    kind: "fewer",
    takes: (j, { stood }) => isGood(j.verdict) && stood,
  },
  {
    id: "agree",
    name: "Only picks the sportsbooks agree on closely",
    why: "When their prices are spread out, one of them being wrong can make a pick look good.",
    since: START,
    kind: "fewer",
    takes: (j, x) => isGood(j.verdict) && apart(j, x) <= CLOSE,
  },
  {
    id: "sharp",
    name: "Only picks Pinnacle or the exchanges like too",
    why: "Those let winners bet big, so their prices are said to be right first.",
    since: START,
    kind: "fewer",
    takes: (j, x) => isGood(j.verdict) && (sharpChance(j, x) ?? 0) >= WORTH,
  },
  {
    id: "other-number",
    name: "Only picks where the sportsbooks have another number than PrizePicks",
    why: "Then PrizePicks is a whole step behind, and not just a little off in price.",
    since: START,
    kind: "fewer",
    takes: (j) => isGood(j.verdict) && j.c.number != null && j.c.number !== j.c.line,
  },
  {
    id: "as-they-say",
    name: "Take the sportsbooks' chance as it is",
    why: "The desk counts a little less than they say, to be careful. Their own chance was nearer what happened in 487 games, just short of the proof asked for.",
    since: START,
    kind: "more",
    takes: (j, { bars }) => isGood(j.verdict) || (j.verdict === "skip" && j.c.basis === "books" && j.c.fair >= bars.trio),
  },
];

/** The rules themselves, to hold the ideas against. */
export const RULES_ID = "rules";

export type IdeaVerdict = "waiting" | "passed" | "failed";
/** What an idea's nights come to so far, against the rules on the same nights. */
export interface IdeaScore {
  id: string;
  nights: number;
  /** Its picks with a closing price, and what they were worth then. */
  picks: number;
  close: number | null;
  /** Picks that count towards the bar (see BAR.picks): the rules' for `fewer`, the ones it adds for `more`. */
  seen: number;
  /** The ones it's judged by: `fewer` holds those it keeps against those it leaves out, `more` those it adds against what a pick needs. */
  gap: number | null;
  /** The error in that. */
  se: number | null;
  verdict: IdeaVerdict;
}
