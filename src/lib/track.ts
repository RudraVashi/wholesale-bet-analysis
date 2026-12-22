/**
 * Track record: every cheat-sheet line the desk prices is saved (the first and last price it
 * saw before the game), graded from ESPN box scores afterwards, and set next to where the
 * books closed, to show whether the desk's chances come true. Lines are scored on the chance
 * the desk counts, the number everything here is judged by. Pure: storage and grading live
 * in lib/server/track.ts.
 */
import { leansOnUntraded } from "@/lib/cheat-sheet";
import { averageOf, scoresOf, type Average, type Scores } from "@/lib/evidence";
import type { Check, CloseAt, LearnedSummary } from "@/lib/learn";
import { gameDay } from "@/lib/format";
import { normName } from "@/lib/pick";
import { invLogit, logit } from "@/lib/pricing/odds";
import { countedOver, noiseOf, sheetCounted } from "@/lib/pricing/trust";
import { blendChance } from "@/lib/research";
import type { CheatRow, Side, Tier } from "@/lib/types";

export { gameDay };

/** The standard 2-pick Power pays 3×, so each pick needs 1/√3 ≈ 57.7%. */
export const TWO_PICK_BREAK_EVEN = 1 / Math.sqrt(3);
/** A change this large between the first and last price counts as the market moving. */
export const MOVE_MIN = 0.03;
/** Player history needs this many earlier games before it's compared with the market. */
export const HISTORY_MIN_GAMES = 5;

export interface TrackObs {
  /** When the prices were observed (the sheet's prices-as-of time). */
  at: string;
  /** The desk's chance of `side`. Read it with chanceOf: until Dec 15 2026 it averaged the sheet with the extra books. */
  fair: number;
  /** The side the books favoured. */
  side: Side;
  /** How many books priced it. */
  books: number;
  /** Who set the chance: the extra books, or only the cheat sheet. Missing on readings before Dec 15 2026 (see basisOf). */
  basis?: "books" | "sheet";
  /** The chance the desk counted for `side`. Missing on readings before Dec 15 2026 (see countedOf). */
  counted?: number;
  /** Share of the lean that counts, for how early the price was (see pricing/trust). Missing when that was all of it. */
  kept?: number;
  /** PrizePicks put the number up after the prices were read, so half as much of the lean counted as `kept` says (see CheatRow). */
  early?: boolean;
  /** Set when extra books (SportsGameOdds, OddsPapi) priced it: the cheat sheet's own chance of `side`, null when it hadn't. */
  sheet?: number | null;
  /** Set when extra books priced it: their own chance of `side`. */
  extra?: number;
  /** How many extra books. */
  extraBooks?: number;
}

/** What happened at the line: the side that won, a push, or void (didn't play). */
export type TrackResult = "over" | "under" | "push" | "void";

export interface TrackLine {
  key: string;
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  startsAt: string;
  stat: string;
  line: number;
  tier: Tier;
  adjusted: boolean | null;
  books: string[];
  first: TrackObs;
  last: TrackObs;
  /** Price readings saved. */
  seen: number;
  result?: TrackResult;
  /** The player's number, when there was a box score. */
  actual?: number | null;
  /** The desk's history chance of More from the player's earlier games, saved when graded. */
  hist?: { over: number; games: number } | null;
  gradedAt?: string;
  /** Where the books closed on this number, once the night's games have been read (see lib/learn). Null when they had no close on it. */
  close?: CloseAt | null;
  /** Why it isn't graded yet, or can't be. */
  note?: string;
  /** Can't be graded automatically (ESPN lacks the player or the stat). */
  skip?: boolean;
}

export interface TrackDay {
  /** Game day, US Eastern (YYYY-MM-DD). */
  day: string;
  lines: Record<string, TrackLine>;
}

export function trackKey(r: Pick<CheatRow, "league" | "player" | "stat" | "line" | "tier" | "startsAt">): string {
  return `${r.league}|${normName(r.player)}|${normName(r.stat)}|${r.line}|${r.tier}|${r.startsAt ?? "?"}`;
}

/** The extra books' chance when they priced the line, else the sheet's: how the desk prices, applied to every saved reading. */
const deskFair = (obs: Pick<TrackObs, "fair" | "extra">) => obs.extra ?? obs.fair;

/** Who set the chance in a reading. */
export const basisOf = (obs: Pick<TrackObs, "basis" | "extra">): "books" | "sheet" =>
  obs.basis ?? (obs.extra !== undefined ? "books" : "sheet");

/** The side the market favoured at its last price (a price a hair under 50% counts the other side). */
export function favouredSide(l: Pick<TrackLine, "last">): Side {
  return deskFair(l.last) >= 0.5 ? l.last.side : l.last.side === "over" ? "under" : "over";
}

/** The chance an observation gives `side`. */
export function chanceOf(obs: Pick<TrackObs, "fair" | "side" | "extra">, side: Side): number {
  const p = deskFair(obs);
  return obs.side === side ? p : 1 - p;
}

/** The chance the desk counted for `side` at the last price; worked out the same way for readings saved before it kept one. */
export function countedOf(l: Pick<TrackLine, "last" | "tier">, side: Side): number {
  const { last } = l;
  if (last.counted != null) return last.side === side ? last.counted : 1 - last.counted;
  const p = chanceOf(last, side);
  if (l.tier !== "standard") return p;
  return basisOf(last) === "sheet" ? sheetCounted(p) : countedOver(p, noiseOf([{ y: logit(p), w: 1, n: last.extraBooks ?? 1 }]));
}

/**
 * The chance the cheat sheet's own books gave `side`, or null when the sheet hadn't priced it.
 * Comparing these, never a price with extra books against one without, keeps books joining or
 * dropping out from looking like the market moving.
 */
export function sheetChance(obs: TrackObs, side: Side): number | null {
  if (obs.extra === undefined) return chanceOf(obs, side);
  return obs.sheet == null ? null : obs.side === side ? obs.sheet : 1 - obs.sheet;
}

/**
 * Adds one cheat-sheet reading to the saved days (creating days as needed) and
 * returns the days it changed. Only priced lines read before their start count,
 * and a reading no newer than the last one saved changes nothing.
 */
export function mergeRows(days: Record<string, TrackDay>, rows: CheatRow[], at: Date): string[] {
  const t = at.getTime();
  if (!Number.isFinite(t)) return [];
  const iso = at.toISOString();
  const touched = new Set<string>();
  for (const r of rows) {
    if (r.fair == null || !r.startsAt) continue;
    const start = Date.parse(r.startsAt);
    if (!Number.isFinite(start) || t >= start) continue;
    const day = gameDay(r.startsAt);
    const d = (days[day] ??= { day, lines: {} });
    const key = trackKey(r);
    const obs: TrackObs = {
      at: iso,
      fair: r.fair,
      side: r.side,
      books: r.books.length,
      ...(r.basis ? { basis: r.basis } : {}),
      ...(r.counted != null ? { counted: r.counted } : {}),
      ...(r.kept != null ? { kept: r.kept } : {}),
      ...(r.early ? { early: true } : {}),
      ...(r.extra ? { sheet: r.sheetFair ?? null, extra: r.extra.fair, extraBooks: r.extra.books.length } : {}),
    };
    const prev = d.lines[key];
    if (!prev) {
      d.lines[key] = {
        key,
        league: r.league,
        player: r.player,
        team: r.team,
        opponent: r.opponent,
        startsAt: r.startsAt,
        stat: r.stat,
        line: r.line,
        tier: r.tier,
        adjusted: r.adjustedPayout,
        books: r.books,
        first: obs,
        last: obs,
        seen: 1,
      };
    } else if (Date.parse(prev.last.at) < t) {
      prev.last = obs;
      prev.seen += 1;
      prev.books = r.books;
      prev.adjusted = r.adjustedPayout ?? prev.adjusted;
    } else {
      continue;
    }
    touched.add(day);
  }
  return [...touched];
}

/**
 * One line per player, stat and game: the last one priced. PrizePicks can move
 * the number during the day, and the same game shouldn't count twice.
 */
export function closingLines(lines: TrackLine[]): TrackLine[] {
  const best = new Map<string, TrackLine>();
  for (const l of lines) {
    const k = `${l.league}|${normName(l.player)}|${normName(l.stat)}|${l.tier}|${l.startsAt}`;
    const prev = best.get(k);
    if (!prev || Date.parse(l.last.at) > Date.parse(prev.last.at)) best.set(k, l);
  }
  return [...best.values()];
}

export interface TrackFilter {
  /** One league, or every league when null. */
  league?: string | null;
  /** Fewest books behind the last price. */
  minBooks?: number;
  /** Leave out lines PrizePicks marks odds-adjusted. */
  standardOnly?: boolean;
}

/**
 * The lines to score. Ones last priced by a chance the desk has since stopped using (see
 * leansOnUntraded; saved until Dec 16 2026) say nothing about the chances it gives now.
 */
export function filterLines(lines: TrackLine[], f: TrackFilter): TrackLine[] {
  return lines.filter(
    (l) =>
      !(basisOf(l.last) === "sheet" && leansOnUntraded(l.tier, l.books)) &&
      (!f.league || l.league === f.league) &&
      l.last.books >= (f.minBooks ?? 1) &&
      (!f.standardOnly || l.adjusted !== true),
  );
}

/** How often a side hit next to how often the desk said it would. */
export interface Rate {
  /** Graded lines (pushes and voids left out). */
  n: number;
  /** The desk's average counted chance for that side. */
  predicted: number;
  /** How often that side hit. */
  actual: number;
  /** 95% range for `actual` (Wilson interval). */
  low: number;
  high: number;
}

export interface Bucket extends Rate {
  lo: number;
  hi: number;
}

export interface Group extends Rate {
  label: string;
  /**
   * How many errors its hits are from what the desk said, counting one game's lines as one. With many
   * groups side by side it takes more than the usual 2 to mean anything (see barFor in lib/evidence).
   */
  t?: number;
}

/** How wrong a set of chances was, next to the books' closing price and to saying 50% every time. */
export interface ScoreCard {
  n: number;
  desk: Scores;
  close: Scores;
  coin: Scores;
  /** Hits less what the desk said, over the same lines. */
  off: Average;
}

/** Wilson 95% interval for `hits` out of `n`. */
export function wilson(hits: number, n: number, z = 1.96): [number, number] {
  if (n <= 0) return [0, 1];
  const p = hits / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}

type Scored = { line: TrackLine; p: number; hit: boolean };

export function rateOf(items: { p: number; hit: boolean }[]): Rate | null {
  const n = items.length;
  if (n === 0) return null;
  const hits = items.reduce((s, i) => s + (i.hit ? 1 : 0), 0);
  const [low, high] = wilson(hits, n);
  return { n, predicted: items.reduce((s, i) => s + i.p, 0) / n, actual: hits / n, low, high };
}

/** The same from sums: how many lines, the chances said and the hits. */
export function rateOfSums(c: Check): Rate | null {
  if (c.n <= 0) return null;
  const [low, high] = wilson(c.hit, c.n);
  return { n: c.n, predicted: c.said / c.n, actual: c.hit / c.n, low, high };
}

/** Calibration bins for the favoured side's chance. */
export const BUCKET_EDGES = [0.5, 0.525, 0.55, 0.575, 0.6, 0.625, 0.65, 0.7, 1];

export interface TrackReport {
  /** Lines saved, one per player, stat and game. */
  saved: number;
  graded: number;
  pushes: number;
  voids: number;
  /** Games not over yet, or box scores not posted. */
  waiting: number;
  /** Can't be graded automatically. */
  skipped: number;
  /** The favoured side, every graded line. */
  overall: Rate | null;
  /** Standard lines the desk counted at or above the 2-pick break-even: the ones worth playing. */
  playable: Rate | null;
  threshold: number;
  calibration: Bucket[];
  byLeague: Group[];
  bySide: Group[];
  /** Priced by sportsbooks, or by the cheat sheet only. */
  bySource: Group[];
  byBooks: Group[];
  byPayout: Group[];
  byStat: Group[];
  /** Lines whose price moved MOVE_MIN or more, counted from the side it moved toward. */
  moved: Rate | null;
  /** The rest, from the favoured side. */
  steady: Rate | null;
  /** Whether the player's own history adds anything to the market's price. */
  history: HistoryCheck | null;
  /** On lines both priced: the extra books (the desk's price) against the cheat sheet. */
  books: BooksCheck | null;
  /** The desk's chances against where the books closed. */
  close: CloseRow[];
  /** Standard lines with a result and a close, scored three ways. */
  scores: ScoreCard | null;
}

/** Chances for the desk's side on one kind of line: what it said and counted, and where the books closed. */
export interface CloseRow {
  label: string;
  n: number;
  said: number;
  counted: number;
  close: number;
  /** How often that side hit, among the graded ones. */
  hit: Rate | null;
}

export interface BooksCheck {
  n: number;
  /** Average log loss per line, lower is better: the cheat sheet alone, the extra books alone (the desk's price), and the two averaged. */
  sheet: number;
  extra: number;
  blend: number;
  /** The favoured side when the two agreed on it, and when they didn't. */
  agree: Rate | null;
  disagree: Rate | null;
}

export interface HistoryCheck {
  n: number;
  /** Average log loss per line, lower is better: the desk's chance, that chance blended with history (counted twice to history's once), history alone. */
  market: number;
  blend: number;
  history: number;
  /** The market's favoured side when the player's history leaned the same way, and when it leaned the other way. */
  agree: Rate | null;
  disagree: Rate | null;
}

const loss = (p: number, hit: boolean) => {
  const c = Math.min(0.995, Math.max(0.005, p));
  return -Math.log(hit ? c : 1 - c);
};

function historyCheck(fav: Scored[]): HistoryCheck | null {
  const rows = fav.flatMap((s) => {
    const h = s.line.hist;
    if (!h || h.games < HISTORY_MIN_GAMES) return [];
    const ph = favouredSide(s.line) === "over" ? h.over : 1 - h.over;
    return [{ ...s, ph, pb: blendChance(s.p, ph, h.games) ?? s.p }];
  });
  if (rows.length === 0) return null;
  const avg = (f: (r: (typeof rows)[number]) => number) => rows.reduce((t, r) => t + f(r), 0) / rows.length;
  return {
    n: rows.length,
    market: avg((r) => loss(r.p, r.hit)),
    blend: avg((r) => loss(r.pb, r.hit)),
    history: avg((r) => loss(r.ph, r.hit)),
    agree: rateOf(rows.filter((r) => r.ph >= 0.5)),
    disagree: rateOf(rows.filter((r) => r.ph < 0.5)),
  };
}

function booksCheck(fav: Scored[]): BooksCheck | null {
  const rows = fav.flatMap((s) => {
    const last = s.line.last;
    if (last.extra === undefined || last.sheet == null) return [];
    const side = favouredSide(s.line);
    const ps = last.side === side ? last.sheet : 1 - last.sheet;
    const pe = last.side === side ? last.extra : 1 - last.extra;
    return [{ ...s, ps, pe, pb: invLogit((logit(ps) + logit(pe)) / 2) }];
  });
  if (rows.length === 0) return null;
  const avg = (f: (r: (typeof rows)[number]) => number) => rows.reduce((t, r) => t + f(r), 0) / rows.length;
  return {
    n: rows.length,
    sheet: avg((r) => loss(r.ps, r.hit)),
    extra: avg((r) => loss(r.pe, r.hit)),
    blend: avg((r) => loss(r.pb, r.hit)),
    agree: rateOf(rows.filter((r) => r.ps >= 0.5 === r.pe >= 0.5)),
    disagree: rateOf(rows.filter((r) => r.ps >= 0.5 !== r.pe >= 0.5)),
  };
}

/** The desk's chances next to where the books closed, for standard lines with a close, graded or not. */
function closeRows(closing: TrackLine[], threshold: number): CloseRow[] {
  const rows = closing.flatMap((l) => {
    if (!l.close || l.tier !== "standard") return [];
    const side = favouredSide(l);
    const p = chanceOf(l.last, side);
    return [
      {
        basis: basisOf(l.last),
        said: p,
        counted: countedOf(l, side),
        close: side === "over" ? l.close.over : 1 - l.close.over,
        graded: l.result === "over" || l.result === "under" ? [{ p, hit: l.result === side }] : [],
      },
    ];
  });
  const groupsOf: [string, (r: (typeof rows)[number]) => boolean][] = [
    ["Worth playing (counted at break-even or better)", (r) => r.counted >= threshold],
    ["Priced by sportsbooks", (r) => r.basis === "books"],
    ["Cheat sheet only", (r) => r.basis === "sheet"],
  ];
  return groupsOf.flatMap(([label, test]) => {
    const g = rows.filter(test);
    if (g.length === 0) return [];
    const avg = (f: (r: (typeof rows)[number]) => number) => g.reduce((t, r) => t + f(r), 0) / g.length;
    return [
      {
        label,
        n: g.length,
        said: avg((r) => r.said),
        counted: avg((r) => r.counted),
        close: avg((r) => r.close),
        hit: rateOf(g.flatMap((r) => r.graded)),
      },
    ];
  });
}

/**
 * How far the market moved between the first and last saved price, as the chance of More. Like
 * is set against like: the extra books when the same number of them priced both, else the
 * cheat sheet's own books. Null when neither priced both.
 */
export function marketShift(l: Pick<TrackLine, "first" | "last">): number | null {
  if (l.first.extra !== undefined && l.last.extra !== undefined && l.first.extraBooks === l.last.extraBooks) {
    return chanceOf(l.last, "over") - chanceOf(l.first, "over");
  }
  const from = sheetChance(l.first, "over");
  const to = sheetChance(l.last, "over");
  return from == null || to == null ? null : to - from;
}

/** What /api/track sends the Track record page. */
export interface TrackPayload {
  /** First and last game day saved, whatever the filters. */
  firstDay: string | null;
  lastDay: string | null;
  /** First game day in range, or null for everything. */
  since: string | null;
  report: TrackReport;
  /** Lines whose games are over and that aren't graded yet (any filter). */
  pending: number;
  /** Latest graded lines in range, newest first. */
  recent: TrackLine[];
  leagues: string[];
  /** What finished games have taught the desk. Null until extra books are set up. */
  learned: LearnedSummary | null;
}

/** The game a line belongs to: its lines win and lose together, so they count as one test. */
const gameOf = (l: TrackLine) => `${l.league}|${[l.team, l.opponent].sort().join("|")}|${l.startsAt.slice(0, 13)}`;
const offOf = (items: Scored[]) => averageOf(items.map((i) => ({ x: (i.hit ? 1 : 0) - i.p, group: gameOf(i.line) })));

function scoreCard(fav: Scored[]): ScoreCard | null {
  const rows = fav.flatMap((s) => {
    const { close, tier } = s.line;
    return close && tier === "standard" ? [{ ...s, closed: favouredSide(s.line) === "over" ? close.over : 1 - close.over }] : [];
  });
  const off = offOf(rows);
  if (!off) return null;
  const by = (p: (r: (typeof rows)[number]) => number) => scoresOf(rows.map((r) => ({ p: p(r), hit: r.hit })))!;
  return { n: rows.length, desk: by((r) => r.p), close: by((r) => r.closed), coin: by(() => 0.5), off };
}

function groups(items: Scored[], labelOf: (l: TrackLine) => string, top = 12): Group[] {
  const by = new Map<string, Scored[]>();
  for (const i of items) {
    const k = labelOf(i.line);
    by.set(k, [...(by.get(k) ?? []), i]);
  }
  const all = [...by.entries()]
    .map(([label, list]) => ({ label, ...rateOf(list)!, t: offOf(list)!.t }))
    .sort((a, b) => b.n - a.n);
  if (all.length <= top) return all;
  const rest = all.slice(top - 1);
  const other = rateOf(rest.flatMap((g) => items.filter((i) => labelOf(i.line) === g.label)));
  return [...all.slice(0, top - 1), { label: "Other", ...other! }];
}

const booksLabel = (n: number) => (n >= 3 ? "3 or more books" : n === 2 ? "2 books" : "1 book");
const payoutLabel = (a: boolean | null) => (a === true ? "Odds-adjusted" : a === false ? "Standard payout" : "Payout not stated");

export function analyze(lines: TrackLine[], threshold = TWO_PICK_BREAK_EVEN): TrackReport {
  const closing = closingLines(lines);
  const graded = closing.filter((l) => l.result === "over" || l.result === "under");
  const fav: Scored[] = graded.map((l) => {
    const side = favouredSide(l);
    return { line: l, p: countedOf(l, side), hit: l.result === side };
  });

  const calibration: Bucket[] = [];
  for (let i = 0; i < BUCKET_EDGES.length - 1; i++) {
    const lo = BUCKET_EDGES[i]!;
    const hi = BUCKET_EDGES[i + 1]!;
    const r = rateOf(fav.filter((s) => s.p >= lo && (s.p < hi || (hi === 1 && s.p <= 1))));
    if (r) calibration.push({ lo, hi, ...r });
  }

  const moved: Scored[] = [];
  const steady: Scored[] = [];
  for (const s of fav) {
    const l = s.line;
    const shift = marketShift(l);
    if (shift == null) continue;
    if (Math.abs(shift) >= MOVE_MIN) {
      const toward: Side = shift > 0 ? "over" : "under";
      moved.push({ line: l, p: countedOf(l, toward), hit: l.result === toward });
    } else {
      steady.push(s);
    }
  }

  return {
    saved: closing.length,
    graded: graded.length,
    pushes: closing.filter((l) => l.result === "push").length,
    voids: closing.filter((l) => l.result === "void").length,
    waiting: closing.filter((l) => !l.result && !l.skip).length,
    skipped: closing.filter((l) => !l.result && l.skip).length,
    overall: rateOf(fav),
    playable: rateOf(fav.filter((s) => s.line.tier === "standard" && s.p >= threshold)),
    threshold,
    calibration,
    byLeague: groups(fav, (l) => l.league),
    bySide: groups(fav, (l) => (favouredSide(l) === "over" ? "More" : "Less")),
    bySource: groups(fav, (l) => (basisOf(l.last) === "books" ? "Sportsbooks" : "Cheat sheet only")),
    byBooks: groups(fav, (l) => booksLabel(basisOf(l.last) === "books" ? (l.last.extraBooks ?? l.last.books) : l.last.books)),
    byPayout: groups(fav, (l) => payoutLabel(l.adjusted)),
    byStat: groups(fav, (l) => `${l.league} ${l.stat}`, 10),
    moved: rateOf(moved),
    steady: rateOf(steady),
    history: historyCheck(fav),
    books: booksCheck(fav),
    close: closeRows(closing, threshold),
    scores: scoreCard(fav),
  };
}
