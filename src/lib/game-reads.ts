import type { ExtraFeed, ExtraProp } from "@/lib/extra-books";
import { gameDay } from "@/lib/format";
import { BOARD_LEAD_MS, COVERS_MS, TOO_LATE_MS } from "@/lib/full-board";
import { JUST_SEEN_MS, usableFor } from "@/lib/pricing/fresh";

/**
 * When to read the sportsbooks' prices again, game by game. Pure.
 *
 * SportsGameOdds counts games, so a league costs as much as each of its games read by itself, and one an
 * hour away needs new prices while one at ten tonight doesn't. Until Dec 22, 2026 whole leagues were read
 * again, as often as their soonest game needed. On a 20-game night the day's share was gone before most games
 * came close: from Dec 16 to 21 half of the NBA lines looked at in their last hour and a half had no price
 * that still counted, and could only be skips.
 *
 * Now each game goes by its own clock. First come the ones PrizePicks' board was just read for: that's when
 * the desk sees every number, and good ones are mostly gone within minutes. What's left goes to prices that
 * have run out, the soonest game first, with a read kept back for each game still to come today. Replaying
 * Nov 1 to Dec 19, 2026 on the same allowance, 97 to 99% of the games on a board had usable prices instead of
 * 72 to 80%, and more good picks turned up, worth as much by the start (see lib/tested).
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Leagues are read for the games of this many hours. */
export const HORIZON_MS = 12 * HOUR;
/** Prices this much older than the board are read again to go with it. */
const OLDER_MS = 10 * MIN;
/**
 * A day full of games may spend this many times its share of the month; quiet days leave enough over.
 * Held to its share, a 25-game night runs out before most of its games.
 */
export const BUSY_DAY = 1.5;
/** PrizePicks' start and the sportsbooks' may differ by this much for the same game. */
const SAME_START_MS = 20 * MIN;
/** A game missing among others at the same time is looked for once more, this long before it: that takes a unit for each of them. */
const LAST_LOOK_MS = 3 * HOUR;

/** A game SportsGameOdds has: its start and its last read, ms. */
export interface GameClock {
  id: string;
  league: string;
  start: number;
  read: number;
}

/** What's left of a month's allowance. */
export interface MonthLeft {
  now: number;
  /** Units left this month above the reserve; null when unknown. */
  remaining: number | null;
  /** Units spent today (US Eastern day). */
  spentToday: number;
  /** When the month's allowance resets, ms. */
  resetsAt: number;
}

const iso = (t: number) => new Date(t).toISOString();

/** Units today may still take: its share of what's left of the month, and half as much again. Unknown never blocks. */
export function leftToday({ now, remaining, spentToday, resetsAt }: MonthLeft): number {
  if (remaining == null) return Infinity;
  const days = Math.max(1, (resetsAt - now) / DAY);
  return Math.floor(Math.min(remaining, ((remaining + spentToday) / days) * BUSY_DAY - spentToday));
}

/** The games a saved read knows of, with or without player prices yet. */
export function gamesIn(feed: ExtraFeed): GameClock[] {
  const out = new Map<string, GameClock>();
  const add = (id: string, startsAt: string | null, readAt: string) => {
    const g = { id, league: feed.league, start: Date.parse(startsAt ?? ""), read: Date.parse(readAt) };
    if (Number.isFinite(g.start) && !((out.get(id)?.read ?? -Infinity) >= g.read)) out.set(id, g);
  };
  for (const g of feed.games ?? []) add(g.id, g.startsAt, g.readAt);
  for (const p of feed.props) if (p.game) add(p.game, p.startsAt, p.fetchedAt ?? feed.fetchedAt);
  return [...out.values()];
}

/** One game in an answer. No start: it's off, or under way. */
export interface GameRead {
  id: string;
  startsAt: string | null;
  props: ExtraProp[];
}

/**
 * A league's saved read with these games read again at `at`. The answer takes the place of what a game had:
 * a price that isn't in it was taken down. A game that was `asked` for and isn't in it keeps its prices, which
 * run out as before, but isn't asked for again until they would have. Games under way go.
 */
export function withGames(feed: ExtraFeed, answer: GameRead[], asked: string[], at: string): ExtraFeed {
  const now = Date.parse(at);
  const got = new Set(answer.map((g) => g.id));
  // The last one for a game is its last read.
  const from = new Map((feed.games ?? []).map((g) => [g.id, g.source ? { source: g.source } : {}]));
  const games = new Map(gamesIn(feed).map((g) => [g.id, { id: g.id, startsAt: iso(g.start), readAt: iso(g.read), ...from.get(g.id) }]));
  for (const id of asked) if (games.has(id)) games.set(id, { ...games.get(id)!, readAt: at });
  for (const { id, startsAt } of answer) {
    if (startsAt) games.set(id, { id, startsAt, readAt: at, ...from.get(id) });
    else games.delete(id);
  }
  const ahead = (startsAt: string | null) => !(Date.parse(startsAt ?? "") <= now);
  return {
    ...feed,
    games: [...games.values()].filter((g) => ahead(g.startsAt)),
    props: [...feed.props.filter((p) => !got.has(p.game ?? "") && ahead(p.startsAt)), ...answer.flatMap((g) => g.props.map((p) => ({ ...p, fetchedAt: at })))],
  };
}

const dayOf = (t: number) => gameDay(iso(t));
const runsOut = (g: GameClock) => g.read + usableFor(g.read, g.start);

/** The games ahead, the soonest first, and what's left for them once each game still waiting for its board has a read kept back. */
function planned(games: Iterable<GameClock>, boardAt: number | null, month: MonthLeft) {
  const ahead = [...games].filter((g) => g.start - month.now > TOO_LATE_MS).sort((a, b) => a.start - b.start);
  const onBoard = (g: GameClock) => boardAt != null && g.start - boardAt <= COVERS_MS;
  const today = dayOf(month.now);
  const waiting = ahead.filter((g) => !onBoard(g) && dayOf(g.start) === today);
  return { ahead, onBoard, waiting, room: Math.max(0, leftToday(month) - waiting.length) };
}

/** The games to read again now, a unit each, the most pressing first. `boardAt`: when PrizePicks' board was last read. */
export function gamesToRead(games: Iterable<GameClock>, boardAt: number | null, month: MonthLeft): GameClock[] {
  const { now } = month;
  const { ahead, onBoard, room } = planned(games, boardAt, month);
  const justRead = boardAt != null && now - boardAt <= JUST_SEEN_MS;
  const first = ahead.filter((g) => justRead && onBoard(g) && boardAt - g.read > OLDER_MS);
  return [...first, ...ahead.filter((g) => !first.includes(g) && now > runsOut(g))].slice(0, room);
}

/** When the next of these games is due to be read again, ms: null when none is, or today's share is spent. */
export function nextGameRead(games: Iterable<GameClock>, boardAt: number | null, month: MonthLeft): number | null {
  if (leftToday(month) < 1) return null;
  const { ahead, waiting, room } = planned(games, boardAt, month);
  const times = room > 0 ? ahead.map(runsOut) : waiting.map((g) => g.start - BOARD_LEAD_MS);
  return times.length ? Math.max(month.now, Math.min(...times)) : null;
}

/** Every game of a league from now on, and a little past the hours asked for: a start may be some minutes off. */
export const wholeLeague = (now: number): Stretch => ({ from: now, to: now + HORIZON_MS + SAME_START_MS, whole: true });

export interface FindInput {
  now: number;
  /** When the league's games PrizePicks has lines for start, ms: one for each game. */
  starts: Iterable<number>;
  /** The games already known. */
  known: Iterable<GameClock>;
  /** How far the league has been read, ms: every game before this was asked for. Null for never. */
  until: number | null;
  /** When its games were last looked for, ms. */
  lookedAt: number | null;
}

/** Part of a league's games to ask for. `whole`: every one from now on, so the answer is the league's new read. */
export interface Stretch {
  from: number;
  to: number;
  whole: boolean;
}

/**
 * The stretch of a league's games to ask for, when PrizePicks has lines for one the desk doesn't know: past
 * what was asked for before, or one that wasn't in the answer, since no sportsbook had it yet. That one is
 * looked for again when prices read the last time would have run out.
 */
export function gamesToFind({ now, starts, known, until, lookedAt }: FindInput): Stretch | null {
  const ahead = [...starts].filter((t) => t - now > TOO_LATE_MS && t <= now + HORIZON_MS).sort((a, b) => a - b);
  if (ahead.some((t) => until == null || t > until)) return until == null || until <= now ? wholeLeague(now) : { ...wholeLeague(now), from: until, whole: false };
  const have = [...known].map((g) => g.start);
  const near = (t: number, all: number[]) => all.filter((x) => Math.abs(x - t) <= SAME_START_MS).length;
  const missing = ahead.filter((t) => {
    const found = near(t, have);
    if (found >= near(t, ahead)) return false;
    if (lookedAt == null) return true;
    return found ? now >= t - LAST_LOOK_MS && lookedAt < t - LAST_LOOK_MS : now > lookedAt + usableFor(lookedAt, t);
  });
  return missing.length ? { from: missing[0]! - SAME_START_MS, to: missing.at(-1)! + SAME_START_MS, whole: false } : null;
}
