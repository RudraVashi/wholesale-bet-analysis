/**
 * What finished games teach the desk. Each night's games come back with the books' closing
 * prices and the players' numbers, and four things are relearned from them:
 *  - each stat's spread, which prices one number off another (pricing/move);
 *  - how much of a chance only the cheat sheet gives is real (pricing/trust);
 *  - how much of an early price's lean is still there when the game starts (pricing/trust);
 *  - whether the desk's chances keep coming true, shown on the Track record page.
 * A fifth is only kept score of: whether it takes too much off a price four or more sportsbooks agree on.
 * The values the desk ships with count as earlier games would, so one odd night moves
 * nothing much. Pure and client-safe; reading and saving live in lib/server/learn.ts.
 */
import { extraFair, type ExtraPrice, type FinishedProp, type PriceOptions, type SourcedPrice } from "@/lib/extra-books";
import { twoWayOver } from "@/lib/pricing/devig";
import { fittedSpreads, moveChance, spreadCertainty, spreadFor, type Spread, type SpreadTuning } from "@/lib/pricing/move";
import { invLogit, logit } from "@/lib/pricing/odds";
import { countedOver, fadeAt, fadeShipped, fadeSure, leaning, SHEET_LEAN, type Fades } from "@/lib/pricing/trust";
import { basisOf, closingLines, sheetChance, type TrackLine, type TrackObs } from "@/lib/track";

/** The last game day behind the shipped values. Later days teach; days up to it only give tracked lines their close. */
export const FIT_THROUGH = "2026-12-14";
/** Leagues learned from: the ones with fitted spreads. */
export const LEARN_LEAGUES = ["NBA", "NFL", "NHL"] as const;

/** How many games a league's lines of one day are from. A game can be listed with two starts, minutes apart, so it goes by its teams, who meet once a day. */
export const gamesIn = (lines: { team: string | null; opponent: string | null }[]): number => new Set(lines.map((l) => [l.team, l.opponent].sort().join("@"))).size;

/** The standard 2-pick break-even: what counts as a line worth playing here. */
const BAR = 1 / Math.sqrt(3);

// ---------------------------------------------------------------------------
// Closing prices that can be trusted.

const BIG_NUMBERS = /yards|yds|longest/;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

const marginOf = (p: Pick<ExtraPrice, "over" | "under">) => 1 / p.over + 1 / p.under - 1;

/**
 * A finished prop's closing prices, without the ones that can't be real. Some finished games
 * come back with stand-in numbers (a 0.5 "close" on receiving yards, for a whole NFL game on
 * Dec 14 2026), so a close has to sit near where the books opened and near each other.
 */
export function saneCloses(p: FinishedProp, maxMargin = 0.25): ExtraPrice[] {
  const big = BIG_NUMBERS.test(p.stat);
  let out = p.prices.filter((x) => {
    const m = marginOf(x);
    return m > -0.02 && m < maxMargin && (!big || x.line >= 4);
  });
  if (out.length === 0) return out;
  const opens = p.prices.map((x) => x.open?.line).filter((l): l is number => l != null && (!big || l >= 4));
  const ref = median(opens.length ? opens : out.map((x) => x.line));
  out = out.filter((x) => Math.abs(x.line - ref) <= Math.max(3, ref * 0.6));
  if (out.length >= 3) {
    const mid = median(out.map((x) => x.line));
    out = out.filter((x) => Math.abs(x.line - mid) <= Math.max(2, mid * 0.35));
  }
  return out;
}

const sourced = (prices: ExtraPrice[]): SourcedPrice[] => prices.map((p) => ({ ...p, source: "sgo", fetchedAt: "" }));

/** Where the books closed on a line. */
export interface CloseAt {
  /** Their chance of More at the line's number. */
  over: number;
  /** The number they hung. */
  number: number | null;
  books: number;
}

/** The books' closing chance of More at `line`, or null without a usable close. */
export function closeAt(prop: FinishedProp, line: number, opts: PriceOptions = {}): CloseAt | null {
  const est = extraFair(sourced(saneCloses(prop)), line, { ...opts, spread: spreadFor(prop.league, prop.stat, opts.spreads) });
  return est ? { over: est.over, number: est.typical ?? null, books: est.books.length } : null;
}

// ---------------------------------------------------------------------------
// Spreads.

/** Numbers a price is tried at: up to three steps away, and goblin- and demon-sized moves on big numbers. */
function trials(line: number): number[] {
  const out = new Set<number>();
  for (const d of [-3, -2, -1, 1, 2, 3]) out.add(line + d);
  if (line >= 15) for (const f of [0.7, 0.85, 0.93, 1.07, 1.15, 1.3]) out.add(Math.round(line * f) + 0.5);
  return [...out].filter((l) => l >= 0.5 && l !== line);
}

/** The number most books closed at, and their chance of More there. Normal margins only. */
function mainClose(p: FinishedProp): { line: number; over: number } | null {
  const closes = saneCloses(p, 0.09);
  if (closes.length === 0) return null;
  const mid = median(closes.map((x) => x.line));
  const near = Math.min(...closes.map((x) => Math.abs(x.line - mid)));
  const counts = new Map<number, number>();
  for (const x of closes) if (Math.abs(x.line - mid) <= near + 1e-9) counts.set(x.line, (counts.get(x.line) ?? 0) + 1);
  const line = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0];
  const at = closes.filter((x) => x.line === line).map((x) => logit(twoWayOver(1 / x.over, 1 / x.under, "power")));
  return { line, over: invLogit(at.reduce((s, y) => s + y, 0) / at.length) };
}

/** The middle number the books opened at, and their chance of More there at the time. */
function openingLine(prices: ExtraPrice[]): { line: number; over: number } | null {
  const opens = prices.map((p) => p.open).filter((o) => o != null);
  if (opens.length === 0) return null;
  const line = opens.map((o) => o.line).sort((a, b) => a - b)[opens.length >> 1]!;
  const at = opens.filter((o) => o.line === line).map((o) => logit(twoWayOver(1 / o.over, 1 / o.under, "power")));
  return { line, over: invLogit(at.reduce((s, y) => s + y, 0) / at.length) };
}

const logLoss = (p: number, hit: boolean) => -Math.log(Math.max(1e-6, hit ? p : 1 - p));

/** Log loss of one prop's close moved to each trial number, against what the player did. */
function moveLoss(close: { line: number; over: number }, score: number, spread: Spread): number {
  let t = 0;
  for (const to of trials(close.line)) if (score !== to) t += logLoss(moveChance(close.line, close.over, to, spread), score > to);
  return t;
}

/** Step in ln c for the slope and curvature of the loss. */
const STEP = 0.2;

/** Slope and curvature of a stat's total log loss in ln c, at the shipped spread. */
export interface SpreadLesson {
  n: number;
  g: number;
  h: number;
}

// ---------------------------------------------------------------------------
// Is the desk too careful?

/**
 * Four or more sportsbooks' own chance against the trimmed one the desk counts (countedOver in pricing/trust), at
 * numbers PrizePicks could hang. Sums by game, since a game's lines rise and fall together.
 */
export interface PlainLesson {
  games: number;
  /** Numbers looked at. */
  n: number;
  /** The log loss of the sportsbooks' own chance less that of the trimmed one: below zero, their own was nearer what happened. */
  d: number;
  /** Per game, those two squared and multiplied. */
  dd: number;
  dn: number;
  nn: number;
}

const NONE: PlainLesson = { games: 0, n: 0, d: 0, dd: 0, dn: 0, nn: 0 };
const PLAIN_BOOKS = 4;
/** PrizePicks' number is rarely further than this from the sportsbooks' middle one. */
const NEAR_MIDDLE = [-1, -0.5, 0, 0.5, 1];

export function plainLesson(props: FinishedProp[]): PlainLesson {
  const games = new Map<string, { d: number; n: number }>();
  for (const p of props) {
    const closes = saneCloses(p);
    if (closes.length < PLAIN_BOOKS) continue;
    const middle = closes.map((x) => x.line).sort((a, b) => a - b)[closes.length >> 1]!;
    const prices = sourced(closes);
    const spread = spreadFor(p.league, p.stat);
    const k = p.game ?? `${p.league}|${p.startsAt}`;
    const g = games.get(k) ?? { d: 0, n: 0 };
    for (const by of NEAR_MIDDLE) {
      const line = middle + by;
      const est = line >= 0.5 && line !== p.score ? extraFair(prices, line, { spread }) : null;
      if (!est) continue;
      g.d += logLoss(est.over, p.score > line) - logLoss(countedOver(est.over, est.se), p.score > line);
      g.n += 1;
    }
    if (g.n > 0) games.set(k, g);
  }
  const out = { ...NONE, games: games.size };
  for (const { d, n } of games.values()) {
    out.n += n;
    out.d += d;
    out.dd += d * d;
    out.dn += d * n;
    out.nn += n * n;
  }
  return out;
}

const addPlain = (a: PlainLesson, b: PlainLesson): PlainLesson => ({ games: a.games + b.games, n: a.n + b.n, d: a.d + b.d, dd: a.dd + b.dd, dn: a.dn + b.dn, nn: a.nn + b.nn });

/** How far their own chance is ahead, in standard errors. Behind when it's below zero. */
export function plainAhead(l: PlainLesson): number {
  if (l.n === 0) return 0;
  const m = l.d / l.n;
  const spread = l.dd - 2 * m * l.dn + m * m * l.nn;
  return spread > 0 ? -l.d / Math.sqrt(spread) : 0;
}

/** What it takes before the desk stops trimming, set on Dec 22, 2026 before looking at all the games together (they came to 2.7). */
export const PLAIN_NEEDS = 3;
/** The games before FIT_THROUGH it was measured on: NBA from January to April 2026, and NBA, NFL and NHL from Dec 2 to 14. */
const PLAIN_SHIPPED: PlainLesson = { games: 381, n: 132023, d: -10.4119, dd: 16.4324, dn: -4191.95, nn: 52883219 };

// ---------------------------------------------------------------------------
// One league's game day.

/** Sums over lines: how many, the chances said, and the hits. */
export interface Check {
  n: number;
  said: number;
  hit: number;
}

export interface LearnedDay {
  league: string;
  /** Game day, US Eastern. */
  day: string;
  readAt: string;
  games: number;
  props: number;
  spreads: Record<string, SpreadLesson>;
  /** Standard lines with both a cheat-sheet chance (x) and a close (y), log-odds sums. */
  sheet: { n: number; xy: number; xx: number };
  /** Prices two or more books agreed on, read earlier in the day, against the close: what went, and what could have. Missing on days read before Dec 21 2026. */
  fade?: { n: number; lost: number; most: number };
  /** Had PrizePicks kept the number the books opened at: the sides worth 57.7% or more by the close. */
  kept: Check;
  /** Markets where the books took 10% or more: More, at the desk's price. */
  lopsided: Check;
  /** Missing on days read before Dec 22 2026. */
  plain?: PlainLesson;
}

export interface Learned {
  days: Record<string, LearnedDay>;
}

export const learnedKey = (league: string, day: string) => `${league}|${day}`;

const add = (c: Check, said: number, hit: boolean) => {
  c.n += 1;
  c.said += said;
  c.hit += hit ? 1 : 0;
};

/** The chance of More counted in a reading before anything was taken off for being early. Null too when PrizePicks changed its number since: that's news, not time. */
function overBefore(o: TrackObs): number | null {
  if (o.early || o.counted == null || !(o.counted > 0.02 && o.counted < 0.98)) return null;
  const p = leaning(o.counted, 1 / (o.kept ?? 1));
  return o.side === "over" ? p : 1 - p;
}

/** A line's first reading only counts as another one when it's this much older than its last. */
const APART_H = 1;

/**
 * What one day's finished games say. `lines`: what the desk said about that day's lines, with where the
 * books closed on them.
 */
export function lessonsOf(
  league: string,
  day: string,
  games: number,
  props: FinishedProp[],
  lines: TrackLine[],
  readAt: string,
): LearnedDay {
  const out: LearnedDay = {
    league,
    day,
    readAt,
    games,
    props: props.length,
    spreads: {},
    sheet: { n: 0, xy: 0, xx: 0 },
    fade: { n: 0, lost: 0, most: 0 },
    kept: { n: 0, said: 0, hit: 0 },
    lopsided: { n: 0, said: 0, hit: 0 },
    plain: plainLesson(props),
  };
  for (const p of props) {
    const shipped = spreadFor(league, p.stat);
    const main = shipped ? mainClose(p) : null;
    if (shipped && main) {
      const at = (d: number) => moveLoss(main, p.score, { c: shipped.c * Math.exp(d), b: shipped.b });
      const up = at(STEP);
      const down = at(-STEP);
      const s = (out.spreads[p.stat] ??= { n: 0, g: 0, h: 0 });
      s.n += 1;
      s.g += (up - down) / (2 * STEP);
      s.h += (up + down - 2 * at(0)) / (STEP * STEP);
    }
    const closes = saneCloses(p);
    const opened = openingLine(closes);
    if (shipped && opened) {
      const { line, over: was } = opened;
      const close = closeAt(p, line);
      // PrizePicks sets its standard lines near even.
      if (close && was >= 0.4 && was <= 0.6 && p.score !== line && close.over > 0.2 && close.over < 0.8) {
        const more = close.over >= 0.5;
        const said = more ? close.over : 1 - close.over;
        if (said >= BAR) add(out.kept, said, p.score > line === more);
      }
    }
    for (const x of closes) {
      if (marginOf(x) < 0.1 || p.score === x.line) continue;
      add(out.lopsided, twoWayOver(1 / x.over, 1 / x.under, "power"), p.score > x.line);
      // One book per prop: the rest would count the same result again.
      break;
    }
  }
  for (const l of closingLines(lines)) {
    const close = l.close?.over;
    if (l.tier !== "standard" || close == null || !(close > 0.02 && close < 0.98)) continue;
    const sheet = sheetChance(l.last, "over");
    if (sheet != null && sheet > 0.02 && sheet < 0.98) {
      const x = logit(sheet);
      out.sheet.n += 1;
      out.sheet.xy += x * logit(close);
      out.sheet.xx += x * x;
    }
    const before = (o: TrackObs) => (Date.parse(l.startsAt) - Date.parse(o.at)) / 3_600_000;
    const looks = before(l.first) - before(l.last) >= APART_H ? [l.first, l.last] : [l.last];
    for (const o of looks) {
      const p = basisOf(o) === "books" && (o.extraBooks ?? o.books) >= 2 ? overBefore(o) : null;
      if (p == null) continue;
      const x = logit(p);
      const s = x * fadeAt(before(o));
      out.fade!.n += 1;
      out.fade!.lost += s * (x - logit(close));
      out.fade!.most += s * s;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// What the desk uses.

export interface Tuning {
  /** Multipliers on the shipped spreads, by "LEAGUE|stat". */
  spreads: SpreadTuning;
  /** Share of a sheet-only chance's lean from 50% that counts. */
  sheetLean: number;
  /** Share of an early price's lean that's gone by the start, by league, far ahead of the game (see pricing/trust). */
  fades: Fades;
}

/** Furthest results may move a spread, in ln c (about a third either way). */
const MAX_SHIFT = 0.3;
/** The shipped sheet lean's weight, as log-odds squared: what the 172 lines behind it carried. */
const SHEET_PRIOR = 7;
/** The most of an early lean results may take away. */
const FADE_MOST = 0.7;

const later = (learned: Learned) => Object.values(learned.days).filter((d) => d.day > FIT_THROUGH);

/** The settings the desk prices with: the shipped ones, moved by every later day's results. */
export function tuningOf(learned: Learned): Tuning {
  const sums = new Map<string, SpreadLesson>();
  let xy = 0;
  let xx = 0;
  const early = new Map<string, { lost: number; most: number }>();
  for (const d of later(learned)) {
    if (d.fade) {
      const e = early.get(d.league) ?? { lost: 0, most: 0 };
      early.set(d.league, { lost: e.lost + d.fade.lost, most: e.most + d.fade.most });
    }
    for (const [stat, s] of Object.entries(d.spreads)) {
      const k = `${d.league}|${stat}`;
      const t = sums.get(k) ?? { n: 0, g: 0, h: 0 };
      sums.set(k, { n: t.n + s.n, g: t.g + s.g, h: t.h + s.h });
    }
    xy += d.sheet.xy;
    xx += d.sheet.xx;
  }
  const spreads: SpreadTuning = {};
  for (const { league, stat } of fittedSpreads()) {
    const s = sums.get(`${league}|${stat}`);
    if (!s) continue;
    const shift = -s.g / (spreadCertainty(league, stat)! + Math.max(0, s.h));
    spreads[`${league}|${stat}`] = Math.exp(Math.min(MAX_SHIFT, Math.max(-MAX_SHIFT, shift)));
  }
  const fades: Fades = {};
  for (const [league, { lost, most }] of early) {
    const sure = fadeSure(league);
    fades[league] = Math.min(FADE_MOST, Math.max(0, (sure * fadeShipped + lost) / (sure + most)));
  }
  return { spreads, sheetLean: Math.min(1, Math.max(0, (SHEET_PRIOR * SHEET_LEAN + xy) / (SHEET_PRIOR + xx))), fades };
}

/** What the Track record page says about it. */
export interface LearnedSummary {
  /** Newest game day read, and when. */
  lastDay: string | null;
  readAt: string | null;
  /** Game days, games and props read since the shipped values were set: what everything below comes from. */
  days: number;
  games: number;
  props: number;
  sheetLean: number;
  sheetLines: number;
  /** Share of a lean that goes between six hours before a game and its start, by league, with the readings it was learned from. */
  early: { league: string; lost: number; lines: number }[];
  /** Spreads results have moved, furthest first, as a change in the usual miss (0.03 = 3% wider). */
  spreads: { league: string; stat: string; change: number; props: number }[];
  kept: Check;
  lopsided: Check;
  /** How far four or more sportsbooks' own chance is ahead of the trimmed one (see plainLesson), and over how many games. */
  plain: { ahead: number; games: number };
}

export function learnedSummary(learned: Learned): LearnedSummary {
  const newest = Object.values(learned.days)
    .sort((a, b) => a.day.localeCompare(b.day) || a.readAt.localeCompare(b.readAt))
    .pop();
  const days = later(learned);
  const t = tuningOf(learned);
  const total = (pick: (d: LearnedDay) => number) => days.reduce((s, d) => s + pick(d), 0);
  const plain = days.reduce((s, d) => addPlain(s, d.plain ?? NONE), PLAIN_SHIPPED);
  const sum = (pick: (d: LearnedDay) => Check): Check => ({
    n: total((d) => pick(d).n),
    said: total((d) => pick(d).said),
    hit: total((d) => pick(d).hit),
  });
  return {
    lastDay: newest?.day ?? null,
    readAt: newest?.readAt ?? null,
    days: new Set(days.map((d) => d.day)).size,
    games: total((d) => d.games),
    props: total((d) => d.props),
    sheetLean: t.sheetLean,
    sheetLines: total((d) => d.sheet.n),
    early: Object.entries(t.fades)
      .map(([league, far]) => ({ league, lost: far * fadeAt(6), lines: total((d) => (d.league === league ? (d.fade?.n ?? 0) : 0)) }))
      .filter((e) => e.lines > 0)
      .sort((a, b) => b.lines - a.lines),
    spreads: Object.entries(t.spreads)
      .map(([k, m]) => {
        const [league, stat] = k.split("|") as [string, string];
        return { league, stat, change: Math.sqrt(m) - 1, props: total((d) => (d.league === league ? (d.spreads[stat]?.n ?? 0) : 0)) };
      })
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change)),
    kept: sum((d) => d.kept),
    lopsided: sum((d) => d.lopsided),
    plain: { ahead: plainAhead(plain), games: plain.games },
  };
}
