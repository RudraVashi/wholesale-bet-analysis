/**
 * Track record: every line the free cheat sheet prices is saved (the first and
 * last price the desk saw before the game) and graded from ESPN box scores
 * afterwards, to show whether the market's chances come true. Pure: storage
 * and grading live in lib/server/track.ts.
 */
import { normName } from "@/lib/pick";
import { blendChance } from "@/lib/research";
import type { CheatRow, Side, Tier } from "@/lib/types";

/** The standard 2-pick Power pays 3×, so each pick needs 1/√3 ≈ 57.7%. */
export const TWO_PICK_BREAK_EVEN = 1 / Math.sqrt(3);
/** A change this large between the first and last price counts as the market moving. */
export const MOVE_MIN = 0.03;
/** Player history needs this many earlier games before it's compared with the market. */
export const HISTORY_MIN_GAMES = 5;

export interface TrackObs {
  /** When the prices were observed (the sheet's prices-as-of time). */
  at: string;
  /** No-vig chance of `side`. */
  fair: number;
  /** The side the books favoured. */
  side: Side;
  /** How many books priced it. */
  books: number;
  /** Set when extra books (SportsGameOdds, OddsPapi) joined: the cheat sheet's own chance of `side`, null when it hadn't priced the line. */
  sheet?: number | null;
  /** Set when extra books joined: their own chance of `side`. */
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

const ET_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });

/** The US Eastern date of a start time: the game day a line belongs to. */
export function gameDay(iso: string): string {
  return ET_DAY.format(new Date(iso));
}

export function trackKey(r: Pick<CheatRow, "league" | "player" | "stat" | "line" | "tier" | "startsAt">): string {
  return `${r.league}|${normName(r.player)}|${normName(r.stat)}|${r.line}|${r.tier}|${r.startsAt ?? "?"}`;
}

/** The side the market favoured at its last price (a price a hair under 50% counts the other side). */
export function favouredSide(l: Pick<TrackLine, "last">): Side {
  return l.last.fair >= 0.5 ? l.last.side : l.last.side === "over" ? "under" : "over";
}

/** The chance an observation gives `side`. */
export function chanceOf(obs: Pick<TrackObs, "fair" | "side">, side: Side): number {
  return obs.side === side ? obs.fair : 1 - obs.fair;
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

export function filterLines(lines: TrackLine[], f: TrackFilter): TrackLine[] {
  return lines.filter(
    (l) =>
      (!f.league || l.league === f.league) &&
      l.last.books >= (f.minBooks ?? 1) &&
      (!f.standardOnly || l.adjusted !== true),
  );
}

/** How often a side hit next to how often the market said it would. */
export interface Rate {
  /** Graded lines (pushes and voids left out). */
  n: number;
  /** The market's average chance for the side counted. */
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
  /** The side the market favoured, every graded line. */
  overall: Rate | null;
  /** Lines the market priced at or above the 2-pick break-even. */
  playable: Rate | null;
  threshold: number;
  calibration: Bucket[];
  byLeague: Group[];
  bySide: Group[];
  byBooks: Group[];
  byPayout: Group[];
  byStat: Group[];
  /** Lines whose price moved MOVE_MIN or more, counted from the side it moved toward. */
  moved: Rate | null;
  /** The rest, from the favoured side. */
  steady: Rate | null;
  /** Whether the player's own history adds anything to the market's price. */
  history: HistoryCheck | null;
  /** Whether the extra books make the price better than the cheat sheet's books alone. */
  books: BooksCheck | null;
}

export interface BooksCheck {
  n: number;
  /** Average log loss per line, lower is better: the cheat sheet's books alone, the extra books alone, and both (the desk's price). */
  sheet: number;
  extra: number;
  blend: number;
  /** The favoured side when the two agreed on it, and when they didn't. */
  agree: Rate | null;
  disagree: Rate | null;
}

export interface HistoryCheck {
  n: number;
  /** Average log loss per line, lower is better: the market alone, the desk's blend (market counted twice), history alone. */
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
    return [{ ...s, ps, pe }];
  });
  if (rows.length === 0) return null;
  const avg = (f: (r: (typeof rows)[number]) => number) => rows.reduce((t, r) => t + f(r), 0) / rows.length;
  return {
    n: rows.length,
    sheet: avg((r) => loss(r.ps, r.hit)),
    extra: avg((r) => loss(r.pe, r.hit)),
    blend: avg((r) => loss(r.p, r.hit)),
    agree: rateOf(rows.filter((r) => r.ps >= 0.5 === r.pe >= 0.5)),
    disagree: rateOf(rows.filter((r) => r.ps >= 0.5 !== r.pe >= 0.5)),
  };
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
}

function groups(items: Scored[], labelOf: (l: TrackLine) => string, top = 12): Group[] {
  const by = new Map<string, Scored[]>();
  for (const i of items) {
    const k = labelOf(i.line);
    by.set(k, [...(by.get(k) ?? []), i]);
  }
  const all = [...by.entries()]
    .map(([label, list]) => ({ label, ...rateOf(list)! }))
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
    return { line: l, p: chanceOf(l.last, side), hit: l.result === side };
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
    // Moves are read from the cheat sheet's own books; a line it never priced at both readings can't say.
    const from = sheetChance(l.first, "over");
    const to = sheetChance(l.last, "over");
    if (from == null || to == null) continue;
    const shift = to - from;
    if (Math.abs(shift) >= MOVE_MIN) {
      const toward: Side = shift > 0 ? "over" : "under";
      moved.push({ line: l, p: chanceOf(l.last, toward), hit: l.result === toward });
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
    playable: rateOf(fav.filter((s) => s.p >= threshold)),
    threshold,
    calibration,
    byLeague: groups(fav, (l) => l.league),
    bySide: groups(fav, (l) => (favouredSide(l) === "over" ? "More" : "Less")),
    byBooks: groups(fav, (l) => booksLabel(l.last.books)),
    byPayout: groups(fav, (l) => payoutLabel(l.adjusted)),
    byStat: groups(fav, (l) => `${l.league} ${l.stat}`, 10),
    moved: rateOf(moved),
    steady: rateOf(steady),
    history: historyCheck(fav),
    books: booksCheck(fav),
  };
}
