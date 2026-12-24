import { extraFair, openIsSane, SGO_LEAGUES, statName, type ExtraIndex, type PriceOptions, type SourcedPrice } from "@/lib/extra-books";
import type { AppId } from "@/lib/apps";
import { averageOf } from "@/lib/evidence";
import type { PickResult } from "@/lib/pick";
import { hourOf } from "@/lib/format";
import type { KeptPlay } from "@/lib/plays";
import { spreadFor } from "@/lib/pricing/move";
import { TENNIS } from "@/lib/tennis";
import type { Side } from "@/lib/types";

/**
 * The check the desk makes by itself before games. PrizePicks sets a number near 50-50 and is slow
 * to change it, while the sportsbooks' prices move until the start, so good picks are lines that got
 * left behind. They turn up all day, fastest close to the start, and mostly outside the few lines the
 * free list shows. With PropLine the desk looks after every read of it: every 2 minutes from an hour and a
 * half before a game, every 3 earlier in the day (see readEvery in lib/propline). That has PrizePicks' whole
 * board and the sportsbooks' prices as of the same minute, and costs no credits.
 *
 * Without it the desk looks every 10 minutes from 90 minutes before a game. As games get close it then reads
 * the board from OddsPapi, which leaves out whole numbers. For those it has up to three credits a day: they buy
 * pages of 100 PrizePicks lines, one stat at a time, where the books' prices say the most has moved, and one
 * waits to read an entry's numbers again when the board can't.
 *
 * What it finds is judged like every other line: nothing here makes a pick look better than it is.
 * Pure: the loop, the reads and the saved nights live in lib/server/pregame.ts.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Looking starts this long before a game, and with PropLine picks up its pace: it's when good picks turn up the fastest. */
export const LEAD_MS = 90 * MIN;
/** How often it looks while a game is that close, without PropLine. */
export const LOOK_EVERY_MS = 10 * MIN;
/** Without a look for this long something's wrong, and nothing waits for one. */
export const LOST_MS = 25 * MIN;
/** Between times it only reads the free list, to learn when the next games are. */
export const IDLE_EVERY_MS = HOUR;
/** The most credits a day, whatever Settings says: one for each page, and for reading an entry's numbers again. */
export const MAX_CREDITS = 3;
/** Lines on a page: what one credit buys. */
export const PAGE_LINES = 100;
/** Pages are bought from this long before the first game on them: earlier, less has moved. */
export const BUY_LEAD_MS = 75 * MIN;
/** No game starting sooner than this: there'd be no time left to play it. */
export const BUY_LATEST_MS = 20 * MIN;
/** Nor later than this: PrizePicks still has time to catch up. */
export const BUY_SPAN_MS = 3.5 * HOUR;
/** Between one page and the next, so each is chosen on newer prices. */
export const BUY_GAP_MS = 15 * MIN;
/** The credit for reading an entry's numbers again is kept while a game is further off than this. */
export const HOLD_MS = 45 * MIN;
/** A page has to promise a good pick in this many games, going by how pages have turned out. */
export const MIN_WORTH = 0.3;

/** Leagues whose lines several sportsbooks price, so a pick there can be judged. */
export const CHECKED_LEAGUES: ReadonlySet<string> = new Set([...SGO_LEAGUES.map((l) => l.league), TENNIS]);
/** Tennis goes on all night somewhere. Matches after this hour (US Central), or before the other, don't keep the desk looking. */
const TENNIS_HOURS = { from: 8, to: 23 };

// ---------------------------------------------------------------------------
// When to look

export interface When {
  /** A game starts within 90 minutes. */
  active: boolean;
  /** The next game's start, ms. */
  first: number | null;
  /** When looking starts for it, ms: past when it's under way. */
  opens: number | null;
}

/** From the starts of the games the desk can judge: is it time to look, and if not, when? */
export function whenToLook(starts: Iterable<number>, now: number): When {
  let first = Infinity;
  for (const t of starts) if (t > now && t < first) first = t;
  if (first === Infinity) return { active: false, first: null, opens: null };
  return { active: first - LEAD_MS <= now, first, opens: first - LEAD_MS };
}

/** Starts of the lines the desk can judge. */
export function gameStarts(lines: Iterable<{ league: string; startsAt: string | null }>): number[] {
  const out = new Set<number>();
  for (const l of lines) {
    const t = Date.parse(l.startsAt ?? "");
    const league = l.league.toUpperCase();
    if (!Number.isFinite(t) || !CHECKED_LEAGUES.has(league)) continue;
    if (league === TENNIS && (hourOf(l.startsAt!) < TENNIS_HOURS.from || hourOf(l.startsAt!) >= TENNIS_HOURS.to)) continue;
    out.add(t);
  }
  return [...out];
}

// ---------------------------------------------------------------------------
// Which page to buy

/** PrizePicks posts a normal pick near 50-50; one the books opened further from it isn't on the page as one. */
const EVEN = 0.54;
/**
 * How often a posted line is worth 55 in 100 or more, by how far the books' chance at their opening
 * number has moved since. From 205 PrizePicks lines of Dec 10 to 16, 2026: 3 of 21, 3 of 41 and 2 of
 * 143. When the books change their number PrizePicks usually follows, which is why it's this seldom.
 */
const LEFT_BEHIND = [
  { moved: 0.07, chance: 0.15 },
  { moved: 0.04, chance: 0.07 },
  { moved: 0, chance: 0.01 },
];
/** PrizePicks lists about this many lines for each one the sportsbooks price near even. */
const LISTED = 1.1;

const commonest = (xs: number[]): number => {
  const n = new Map<number, number>();
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0];
};

/** How likely the line PrizePicks posted for a prop is good by now. Null when it probably posted none, or the books don't say where they opened. */
export function leftBehind(prices: SourcedPrice[], league: string, stat: string, opts: PriceOptions = {}): number | null {
  const both = prices.filter((p) => p.open && openIsSane(p.open.line, p.line));
  // A single book's move is as likely its own as the market's.
  if (new Set(both.map((p) => p.book)).size < 2) return null;
  const posted = commonest(both.map((p) => p.open!.line));
  const at = { ...opts, spread: spreadFor(league, stat, opts.spreads) };
  const then = extraFair(both.map((p) => ({ ...p, ...p.open! })), posted, at);
  const now = extraFair(both, posted, at);
  if (!then || !now || Math.max(then.over, then.under) > EVEN) return null;
  const moved = Math.abs(now.over - then.over);
  return LEFT_BEHIND.find((b) => moved >= b.moved)!.chance;
}

/** A page bought: one stat's lines for a league's games starting from `from` and before `to`. */
export interface PageWindow {
  league: string;
  stat: string;
  from: string;
  to: string;
}

export interface PagePlan extends PageWindow {
  /** Games expected to have a good pick on it, going by how the stat's earlier pages turned out too. */
  worth: number;
  /** Good picks expected on it, by the books' moves alone. */
  expected: number;
  /** Lines expected on it. */
  lines: number;
}

/** How a stat's pages did: good picks expected and found, and the lines on them. */
export interface StatScore {
  expected: number;
  found: number;
  lines: number;
}
export const scoreKey = (p: Pick<PageWindow, "league" | "stat">) => `${p.league}|${p.stat}`;
/** A record counts for half once its pages should have held this many good picks. */
const TRUST = 4;
/** Pages are taken to keep half their promise until they've shown otherwise: the first three had 2 good picks of 10 expected. */
const KEPT = 0.5;
/**
 * How much of what the books' moves promise to expect from a stat's page: by its own record, and by every
 * page's until it has one. Nothing at all when each of its pages came back empty: PrizePicks doesn't post
 * the stat, or calls it something else.
 */
function trusted(scores: Map<string, StatScore>): (key: string) => number {
  const shrunk = (s: Pick<StatScore, "expected" | "found">, to: number) => (s.found + TRUST * to) / (s.expected + TRUST);
  const all = { expected: 0, found: 0 };
  for (const s of scores.values()) {
    if (s.lines === 0) continue;
    all.expected += s.expected;
    all.found += s.found;
  }
  const overall = shrunk(all, KEPT);
  return (key) => {
    const s = scores.get(key);
    return !s ? overall : s.lines === 0 ? 0 : shrunk(s, overall);
  };
}

export interface PlanInput {
  index: ExtraIndex;
  now: number;
  opts?: PriceOptions;
  /** Pages bought already: the same stat isn't bought twice for the same games. */
  bought?: PageWindow[];
  /** How each stat's earlier pages turned out. */
  scores?: Map<string, StatScore>;
  /** Lines the whole board showed already, by the index's keys: a page adds nothing about those. */
  seen?: ReadonlySet<string>;
}

/**
 * The page worth buying now, or null. A page holds one stat for games that start close together, so
 * every stat and every run of start times is scored by how many games should have a good pick on it.
 * One good pick per game counts, since an entry takes one from each, so it takes two games or more.
 */
export function bestPage({ index, now, opts, bought = [], scores = new Map(), seen }: PlanInput): PagePlan | null {
  interface Prop {
    t: number;
    game: string;
    chance: number;
  }
  const stats = new Map<string, { league: string; stat: string; props: Prop[] }>();
  for (const [key, entries] of index) {
    const [league, , statKey] = key.split("|") as [string, string, string];
    const stat = statName(league, statKey);
    if (!stat) continue;
    for (const e of entries) {
      const t = Date.parse(e.startsAt ?? "");
      if (!(t >= now + BUY_LATEST_MS) || t > now + BUY_SPAN_MS) continue;
      const have = bought.some((b) => b.league === league && b.stat === stat && Date.parse(b.from) <= t && t < Date.parse(b.to));
      const chance = have ? null : seen?.has(key) ? 0 : leftBehind(e.prices, league, statKey, opts);
      if (chance == null) continue;
      const k = scoreKey({ league, stat });
      const s = stats.get(k) ?? { league, stat, props: [] };
      s.props.push({ t, game: e.game ?? e.startsAt!, chance });
      stats.set(k, s);
    }
  }

  const share = trusted(scores);
  let best: PagePlan | null = null;
  for (const [k, s] of stats) {
    const times = [...new Set(s.props.map((p) => p.t))].sort((a, b) => a - b);
    for (let i = 0; i < times.length && times[i]! - now <= BUY_LEAD_MS; i++) {
      const none = new Map<string, number>();
      let lines = 0;
      let good = 0;
      for (let j = i; j < times.length; j++) {
        for (const p of s.props) {
          if (p.t !== times[j]) continue;
          lines += LISTED;
          good += p.chance;
          none.set(p.game, (none.get(p.game) ?? 1) * (1 - p.chance));
        }
        const games = [...none.values()].reduce((n, x) => n + 1 - x, 0);
        // Past a full page, which lines come back is PrizePicks' choice.
        const fits = Math.min(1, PAGE_LINES / lines);
        const worth = none.size > 1 ? games * fits * share(k) : 0;
        if (!best || worth > best.worth + 1e-9) {
          best = {
            league: s.league,
            stat: s.stat,
            from: iso(times[i]!),
            to: iso(times[j]! + MIN),
            worth,
            expected: good * fits,
            lines: Math.min(PAGE_LINES, Math.round(lines)),
          };
        }
      }
    }
  }
  return best && best.worth >= MIN_WORTH ? best : null;
}

const iso = (t: number) => new Date(t).toISOString();

// ---------------------------------------------------------------------------
// What it may spend

export interface Allowance {
  now: number;
  /** Credits a day, from Settings. */
  cap: number;
  /** Credits used today by this check, for pages and for reading numbers again. */
  spent: number;
  /** Credits left this month; null when unknown. */
  remaining: number | null;
  /** Credits Settings keeps back. */
  reserve: number;
  /** When the month's credits come back, ms. */
  resetsAt: number | null;
}

/** Credits for the day: never more than the cap, and no faster than lasts the month. */
function dayCredits(a: Allowance): number {
  if (a.remaining == null) return 0;
  const days = a.resetsAt == null ? 31 : Math.max(1, Math.ceil((a.resetsAt - a.now) / DAY));
  return Math.min(a.cap, MAX_CREDITS, Math.ceil((a.remaining + a.spent - a.reserve) / days));
}

/**
 * Pages it may buy now, never into the reserve. On a day with games from noon to night, each wave gets
 * its share, so the first doesn't take them all. Nothing while the count is unknown.
 */
export function pagesLeft(
  a: Allowance & {
    /** Of today's games, the share starting within a page's reach or already under way. */
    begun: number;
    /** Keep a credit, when there's more than one, to read an entry's numbers again. */
    hold: boolean;
  },
): number {
  const due = Math.ceil(dayCredits(a) * Math.min(1, Math.max(0, a.begun)) - 1e-9);
  const most = a.hold && due > 1 ? due - 1 : due;
  return Math.max(0, Math.min(most - a.spent, (a.remaining ?? 0) - a.reserve));
}

/** Whether a credit is left to read an entry's numbers again. The day's later games don't come into it: the entry is now. */
export const canReread = (a: Allowance): boolean => a.spent < dayCredits(a) && (a.remaining ?? 0) - a.reserve >= 1;

/** Share of the day's games that start within a page's reach of now, or already have. */
export function shareBegun(starts: Iterable<number>, now: number): number {
  let all = 0;
  let begun = 0;
  for (const t of starts) {
    all += 1;
    if (t <= now + BUY_SPAN_MS) begun += 1;
  }
  return all ? begun / all : 0;
}

// ---------------------------------------------------------------------------
// What it found, and how that went

/**
 * Goes up when the way picks are chosen changes. A record only says something about the rules that made
 * it, so each night is kept with its own. 2, from Dec 21, 2026: early prices count for less (see
 * lib/pricing/trust), a good number is trusted for minutes instead of an hour, and the whole board is read.
 * 3, later that day: a number newer than the sportsbooks' prices waits for new ones (see pricesSince in
 * lib/extra-books), and a player's picks count as one. 4, from Dec 22, 2026: prices from PropLine, a minute or
 * two old, from up to eleven books, looked at every 2 minutes before games and all day long.
 */
export const RULES = 4;

/** What the nights are saved as. */
export const NIGHTS = "pregame";

/** A pick that was good enough when a look first saw it, or was in the entry. */
export interface NightPick {
  id: string;
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  stat: string;
  line: number;
  side: Side;
  startsAt: string | null;
  /** The chance counted for it then. */
  chance: number;
  at: string;
  result?: Exclude<PickResult, "open">;
  /** The player's number, from the box score. */
  actual?: number | null;
  /** Can't be scored from box scores. */
  skip?: boolean;
  /** The sportsbooks' chance for it when they closed. Null when they had no price on it then, missing until that's read. */
  close?: number | null;
}

/** The first entry a night's checks found. */
export interface NightEntry {
  at: string;
  /** "power-3". */
  entry: string;
  /** Its picks, by id. */
  picks: string[];
  /** The chance every pick hits. */
  pAll: number;
  /** The least the app has to pay for it to be worth playing. */
  needs: number;
}

export interface NightPage extends PageWindow {
  at: string;
  lines: number;
  /** Good picks expected on it, and found. */
  expected: number;
  found: number;
}

/** Numbers read again for an entry. */
export interface NightReread {
  at: string;
  picks: {
    id: string;
    /** When the number was read before, and what the pick was worth then. */
    read: string | null;
    was: number | null;
    /** What it was worth when asked about. */
    chance: number;
    /** PrizePicks still had that number, on that side. */
    stood: boolean;
  }[];
}

export interface Night {
  /** Game day, US Eastern. */
  day: string;
  /** The rules its picks were chosen by (see RULES). Missing on the first ones. */
  rules?: number;
  looks: number;
  lookedAt: string;
  /** The most lines judged in one look. */
  checked: number;
  /** Credits used. */
  spent: number;
  pages: NightPage[];
  picks: NightPick[];
  /** The first entry whose numbers were just read. */
  entry: NightEntry | null;
  /** Discounts it called worth using, at PrizePicks' lowered number (see lib/discount). */
  discounts?: NightPick[];
  /** Picks it called worth playing at the other apps, at their numbers (see lib/apps). */
  apps?: (NightPick & { app: AppId })[];
  rereads?: NightReread[];
  /** Lines that were in an entry with their numbers just read, by propKey. They aren't read again. */
  sure?: string[];
  /** The last look couldn't read an entry's numbers again. */
  unread?: boolean;
}

/** A stat's pages over earlier nights: which ones hold good picks is learned as they're bought. */
export function statScores(nights: Night[]): Map<string, StatScore> {
  const out = new Map<string, StatScore>();
  for (const p of nights.flatMap((n) => n.pages)) {
    const s = out.get(scoreKey(p)) ?? { expected: 0, found: 0, lines: 0 };
    out.set(scoreKey(p), { expected: s.expected + p.expected, found: s.found + p.found, lines: s.lines + p.lines });
  }
  return out;
}

export interface PregameRecord {
  /** The first night in it. */
  since: string | null;
  /** Nights checked, and those with an entry. */
  nights: number;
  entries: number;
  /** Entries whose picks have all been scored, and those that hit. A pick that tied or didn't play leaves the entry out. */
  scored: number;
  hit: number;
  /** The chance each scored entry had. */
  chances: number[];
  /** Good picks scored, those that hit, and how many the chances said would. */
  picks: { graded: number; hits: number; expected: number };
  /**
   * The picks the sportsbooks still had a price on when they closed: the average chance the desk gave them,
   * the average they closed at, and its standard error (picks from one game count as one). It says whether
   * the picks were any good long before the results can. Null until there are any.
   */
  close: { n: number; said: number; closed: number; se: number } | null;
}

export function pregameRecord(nights: Night[]): PregameRecord {
  const r: PregameRecord = { since: nights[0]?.day ?? null, nights: nights.length, entries: 0, scored: 0, hit: 0, chances: [], picks: { graded: 0, hits: 0, expected: 0 }, close: null };
  const closes: { said: number; x: number; group: string }[] = [];
  for (const n of nights) {
    for (const p of n.picks) {
      if (p.close != null) closes.push({ said: p.chance, x: p.close, group: `${n.day}|${[p.team, p.opponent].sort().join("|") || p.player}` });
      if (p.result !== "hit" && p.result !== "miss") continue;
      r.picks.graded += 1;
      r.picks.expected += p.chance;
      if (p.result === "hit") r.picks.hits += 1;
    }
    if (!n.entry) continue;
    r.entries += 1;
    const legs = n.entry.picks.map((id) => n.picks.find((p) => p.id === id)?.result);
    const hit = legs.length > 0 && legs.every((x) => x === "hit");
    if (!hit && !legs.includes("miss")) continue;
    r.scored += 1;
    r.chances.push(n.entry.pAll);
    if (hit) r.hit += 1;
  }
  const at = averageOf(closes);
  if (at) r.close = { n: at.n, said: closes.reduce((s, c) => s + c.said, 0) / at.n, closed: at.mean, se: at.se };
  return r;
}

/** How some of its picks did: discounts, or those at another app. Null before any has been scored. */
export function recordOf(picks: NightPick[]): PregameRecord["picks"] | null {
  const done = picks.filter((d) => d.result === "hit" || d.result === "miss");
  return done.length ? { graded: done.length, hits: done.filter((d) => d.result === "hit").length, expected: done.reduce((s, d) => s + d.chance, 0) } : null;
}

/** The nights the rules in use now chose picks for, and the ones before. */
export const byRules = (nights: Night[]): { now: Night[]; before: Night[] } => ({
  now: nights.filter((n) => (n.rules ?? 1) === RULES),
  before: nights.filter((n) => (n.rules ?? 1) !== RULES),
});

/** What the pages are told about the check. */
export interface PregameStatus {
  /** Why it isn't running, when it isn't: switched off where the desk runs, or no sportsbooks to judge picks by. */
  off: "switched_off" | "no_books" | null;
  /** Credits a day it may use: 0 to 3. */
  cap: number;
  /** PrizePicks credits left this month, as of the last answer; null when unknown. */
  left: number | null;
  active: boolean;
  /** How often it looks now, ms. Null when it isn't looking. */
  every: number | null;
  /** When the last hour and a half before the next game starts (or started), and that game. */
  opensAt: string | null;
  firstGame: string | null;
  nextLookAt: string | null;
  /**
   * The numbers it can still check before an entry that leans on them is shown: any line's while it has a
   * credit for it, only the free list's without one, and none while it isn't looking.
   */
  confirms: "any" | "listed" | null;
  /** PrizePicks' whole board: when it was last read, and the lines on it for games still to start. `whole`: whole numbers too, so no credit is needed for those. */
  board: { at: string; lines: number; whole: boolean } | null;
  /** The phone gets an alert when there's something to play. `sent`: what today's said to play. */
  alerts?: boolean;
  sent?: { at: string; play: KeptPlay }[];
  /** Today's looks; null before the first. `entry`: the first one that turned up. `reread`: the last time numbers were read again. */
  today:
    | (Pick<Night, "looks" | "lookedAt" | "checked" | "spent" | "pages" | "picks"> & {
        sure: string[];
        entry: Pick<NightEntry, "at" | "entry"> | null;
        reread: { at: string; asked: number; stood: number } | null;
      })
    | null;
  /** The last day before that with good picks, to show how they did. */
  before: Pick<Night, "day" | "picks"> | null;
  /** How it has done by the rules in use now, and by the ones before them. */
  record: PregameRecord;
  older: PregameRecord | null;
  /** How its discounts, and its picks at each of the other apps, have done. */
  discounts?: PregameRecord["picks"] | null;
  apps?: Partial<Record<AppId, PregameRecord["picks"]>>;
}

/** Whether it has looked since a time. */
export const lookedSince = (p: PregameStatus, at: string | null): boolean => p.today != null && Date.parse(p.today.lookedAt) >= Date.parse(at ?? "");
