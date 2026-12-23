import "server-only";
import {
  againNow,
  compactCatalogue,
  findPrices,
  gamesAgain,
  indexFeeds,
  ODDSPAPI_BOARD,
  ODDSPAPI_BOOK,
  ODDSPAPI_TOURNAMENTS,
  oddsPapiProps,
  quotedRow,
  SGO_BOOKS,
  SGO_LEAGUES,
  sgoFinishedProps,
  sgoGame,
  sgoOddIds,
  SOURCE_LABEL,
  playerKey,
  type Again,
  type ExtraFeed,
  type ExtraIndex,
  type FinishedProp,
  type OddsPapiCatalogue,
  type PriceOptions,
} from "@/lib/extra-books";
import { boardDue, boardOffers, newestOf, nextBoardAt, type FullBoard } from "@/lib/full-board";
import { BUSY_DAY, gamesIn, gamesToFind, gamesToRead, HORIZON_MS, leftToday, nextGameRead, wholeLeague, withGames, type GameClock, type MonthLeft, type Stretch } from "@/lib/game-reads";
import { justSeen } from "@/lib/pricing/fresh";
import { isFullGame } from "@/lib/pricing/price-row";
import { listKeys, readBig, readJson, removeJson, withLock, writeJson } from "@/lib/server/cache";
import { boardsAlong, propLineBoard, propLineConfigured, propLineCovers, propLineDue, propLineFeeds, propLineHealth, propLineOn, refreshPropLine, spareHealth, type PropLineAsk } from "@/lib/server/propline";
import { askSource, SourceError } from "@/lib/server/source-error";
import { joinProps, TENNIS, TENNIS_SPORT, tennisCatalogue, tennisFixtures, tennisOffers, tennisProps, type TennisCatalogue } from "@/lib/tennis";
import { gameDay } from "@/lib/track";
import type { ApiErrorInfo, ExtraBooksHealth, ExtraSource, ExtraSourceHealth, PropRow } from "@/lib/types";

/**
 * Extra books, read on the server: PropLine with ParlayAPI as its spare (see lib/server/propline),
 * SportsGameOdds (six US sportsbooks) and OddsPapi (Pinnacle). While PropLine or the spare answers
 * it has every price the desk needs, minutes old at most: SportsGameOdds is then only asked where the
 * books opened, once for each game, and OddsPapi for tennis. When neither does, they're the desk's prices.
 *
 * Both of their free plans are monthly allowances, so reads are paced, and nothing is read
 * past a day's share of what's left this month. SportsGameOdds counts games: a league's
 * are looked up once the desk has lines for them in the next 12 hours, then each is read
 * again by itself (see lib/game-reads). OddsPapi counts requests, one for every league at
 * once: Pinnacle's prices go with PrizePicks' board. Keys stay on the server and out of logs.
 */

const SGO_BASE = "https://api.sportsgameodds.com/v2";
const OP_BASE = "https://api.oddspapi.io/v4";

/** The sources with a monthly allowance. */
type Monthly = Exclude<ExtraSource, "propline" | "parlay">;

/** Kept back from automatic reads so "Read now" still works late in the month. */
const RESERVE: Record<Monthly, number> = { sgo: 100, oddspapi: 10 };
const DEFAULT_LIMIT: Record<Monthly, number> = { sgo: 2500, oddspapi: 250 };
/** Finished games (one unit each, see readFinishedDay) may take this share of a day's units, and none once fewer than this are left. */
const LEARN_SHARE = 0.25;
const LEARN_KEEP = 200;
/** SportsGameOdds' free plan allows 10 requests a minute; finished games are read slowly, to leave room for live prices. */
const SGO_PER_MINUTE = 9;
const FINISHED_SPACING_MS = 10_000;
/**
 * Where a day's OddsPapi requests go: PrizePicks' whole board, which nothing else shows; tennis, on days
 * PrizePicks has any; and Pinnacle for the other leagues, one sharp book next to six more, the rest.
 * A busy night may use half as much again.
 */
const SHARES = { board: 0.6, tennis: 0 };
const TENNIS_DAY = { board: 0.4, tennis: 0.4 };
/** The books tennis is priced from: the sharpest, and the one that hangs the most numbers. One request each. */
const TENNIS_BOOKS = ["pinnacle", "betrivers"] as const;
/** What one look at tennis takes: the matches, PrizePicks' lines on them, and each book's prices. */
const TENNIS_COST = 2 + TENNIS_BOOKS.length;
/** Tournaments one request can ask for. */
const TENNIS_TOURNAMENTS = 5;
/** Matches are read from this long before the first of them, and again after this long. */
const TENNIS_LEAD_MS = 90 * 60_000;
const TENNIS_GAP_MS = 3.5 * 3600_000;
/** How far ahead a look at tennis reaches: a day in Australia is an evening and a night here. */
const TENNIS_AHEAD_MS = 14 * 3600_000;
/** The board isn't read twice within this. */
const BOARD_GAP_MS = 4 * 60_000;
/** Lines are kept this long after a read; a game's go when it starts. */
const BOARD_KEEP_MS = 12 * 3600_000;
/** "Read now" waits this long after the last read: SportsGameOdds' free plan updates every 10 minutes. */
const MANUAL_MIN_MS = 10 * 60_000;
/** Pinnacle isn't read again within this of its last try, whatever came of it: a failed one may count too. */
const PINNACLE_GAP_MS = 20 * 60_000;
/** After a try that failed, SportsGameOdds isn't asked again for this long. */
const RETRY_MS = 5 * 60_000;
/** OddsPapi wants half a second between calls; a 429 still counts against the month. */
const OP_SPACING_MS = 650;
const CATALOGUE_MAX_AGE_MS = 30 * 86_400_000;
const CATALOGUE_RECHECK_MS = 86_400_000;

const STATE_KEY = "books-state";
const CATALOGUE_KEY = "books-oddspapi-markets";
const BOARD_KEY = "fullboard";
const feedsKey = (s: Monthly) => `books-feeds-${s}`;
/** A finished day's games, kept for another desk sharing this folder: each would otherwise pay for them. */
const FINISHED = "books-finished-";
const FINISHED_DAYS = 8;
type FinishedDay = { games: number; props: FinishedProp[] };

interface SourceState {
  /** Last successful read per league. SportsGameOdds: when its games were last looked for. */
  read: Record<string, string>;
  /** SportsGameOdds: how far each league has been asked for. */
  until?: Record<string, string>;
  lastAttemptAt: string | null;
  /** What reading a whole league cost last time (SportsGameOdds objects). */
  cost: Record<string, number>;
  /** From the source's own usage endpoint, plus anything spent since. */
  used: number | null;
  limit: number | null;
  usageMonth: string | null;
  /** The last day (US Eastern) the source's own count was taken. */
  usageDay?: string | null;
  /** Spent today (US Eastern day), counted here; and how much of it read finished games. */
  day: string | null;
  spentToday: number;
  learnedToday?: number;
  /** SportsGameOdds: games read again by themselves today, and when each was last asked for. */
  againToday?: number;
  againAt?: Record<string, string>;
  error: ApiErrorInfo | null;
  retryAfter: string | null;
  /** OddsPapi: the catalogue looked out of date. */
  staleCatalogue?: boolean;
  /** OddsPapi: when PrizePicks' board was last asked for, and how many of today's requests that took. */
  boardAt?: string | null;
  boardToday?: number;
  /** OddsPapi: when tennis was last read, what it took today, and the last day (US Eastern) PrizePicks had any. */
  tennisAt?: string | null;
  tennisToday?: number;
  tennisDay?: string | null;
}

type State = Record<Monthly, SourceState>;

const emptySource = (): SourceState => ({
  read: {},
  lastAttemptAt: null,
  cost: {},
  used: null,
  limit: null,
  usageMonth: null,
  day: null,
  spentToday: 0,
  error: null,
  retryAfter: null,
});

async function readState(): Promise<State> {
  const s = await readJson<Partial<State>>(STATE_KEY);
  return { sgo: { ...emptySource(), ...(s?.sgo ?? {}) }, oddspapi: { ...emptySource(), ...(s?.oddspapi ?? {}) } };
}

function keyFor(source: Monthly): string | null {
  const v = (source === "sgo" ? process.env.SPORTSGAMEODDS_API_KEY : process.env.ODDSPAPI_API_KEY)?.trim();
  return v ? v : null;
}

export function extraBooksConfigured(): boolean {
  return Boolean(propLineConfigured() || keyFor("sgo") || keyFor("oddspapi"));
}

const monthOf = (now: number) => new Date(now).toISOString().slice(0, 7);
/** Both allowances reset at the start of the month, UTC. */
const monthEnd = (now: number) => {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
};

/** A new month resets the count; a new day resets today's. */
function roll(st: SourceState, now: number) {
  const day = gameDay(new Date(now).toISOString());
  if (st.day !== day) {
    st.day = day;
    st.spentToday = 0;
    st.learnedToday = 0;
    st.againToday = 0;
    st.againAt = {};
    st.boardToday = 0;
    st.tennisToday = 0;
  }
  if (st.usageMonth && st.usageMonth !== monthOf(now)) {
    st.used = 0;
    st.usageMonth = monthOf(now);
  }
}

function spend(st: SourceState, units: number, now: number) {
  roll(st, now);
  st.spentToday += units;
  if (st.used != null) st.used += units;
  else st.usageMonth = st.usageMonth ?? monthOf(now);
}

/**
 * Takes the source's own count. Anything it counted that the desk didn't (the same key used
 * elsewhere, or a source counting differently) joins today's spend too, when the last count
 * was also today: older use can't be dated, and only lowers what's left for the month.
 * Returns that difference.
 */
function settleUsage(st: SourceState, actual: number, now: number): number {
  roll(st, now);
  const extra = st.used != null && st.usageMonth === monthOf(now) ? Math.max(0, actual - st.used) : 0;
  if (st.usageDay === st.day) st.spentToday += extra;
  st.used = actual;
  st.usageMonth = monthOf(now);
  st.usageDay = st.day;
  return extra;
}

const remaining = (source: Monthly, st: SourceState, manual: boolean): number | null =>
  st.used == null ? null : (st.limit ?? DEFAULT_LIMIT[source]) - st.used - (manual ? 0 : RESERVE[source]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Times of the last minute's SportsGameOdds requests. */
const sgoCalls: number[] = [];

/** Waits until another SportsGameOdds request fits in the minute. */
async function sgoTurn() {
  for (;;) {
    const now = Date.now();
    while (sgoCalls.length && now - sgoCalls[0]! >= 60_000) sgoCalls.shift();
    if (sgoCalls.length < SGO_PER_MINUTE) {
      sgoCalls.push(now);
      return;
    }
    await sleep(60_050 - (now - sgoCalls[0]!));
  }
}

async function getJson(source: Monthly, url: string, key: string, headers: Record<string, string> = {}): Promise<unknown> {
  if (source === "sgo") await sgoTurn();
  const res = await askSource(source, url, key, headers);
  return res.json().catch(() => null) as Promise<unknown>;
}

// ---------------------------------------------------------------------------
// Feeds on disk.

async function readFeeds(source: Monthly): Promise<ExtraFeed[]> {
  return (await readBig<ExtraFeed[]>(feedsKey(source))) ?? [];
}

async function saveFeeds(source: Monthly, fresh: ExtraFeed[]) {
  const keep = (await readFeeds(source)).filter((f) => !fresh.some((n) => n.league === f.league));
  await writeJson(feedsKey(source), [...keep, ...fresh]);
}

export async function allFeeds(): Promise<ExtraFeed[]> {
  return (await Promise.all([propLineFeeds(), readFeeds("sgo"), readFeeds("oddspapi")])).flat();
}

export async function extraIndex(now = Date.now()): Promise<ExtraIndex> {
  return indexFeeds(await allFeeds(), now);
}

/** Board rows priced by the extra books too (see quotedRow). Full-game lines only: the extra books' prices are all for full games. */
export async function withBookQuotes(rows: PropRow[], opts: PriceOptions = {}, now = Date.now()): Promise<PropRow[]> {
  const index = await extraIndex(now);
  return rows.map((r) => (isFullGame(r.period) ? quotedRow(r, findPrices(index, r), opts) : r));
}

// ---------------------------------------------------------------------------
// Which leagues are wanted, and when.

/** When the games the desk has lines for start, per league, ms: one for each game of the next 12 hours, the soonest first. */
export type Wanted = Map<string, number[]>;

export function wantedLeagues(lines: { league: string; startsAt: string | null; team?: string | null; opponent?: string | null }[], now = Date.now()): Wanted {
  const out = new Map<string, Map<string, number>>();
  for (const l of lines) {
    const t = Date.parse(l.startsAt ?? "");
    if (!Number.isFinite(t) || t <= now || t > now + HORIZON_MS) continue;
    const league = l.league.toUpperCase();
    const teams = l.team && l.opponent ? [l.team, l.opponent].sort().join(" ") : "";
    out.set(league, (out.get(league) ?? new Map()).set(`${t} ${teams}`, t));
  }
  // A line that doesn't name its teams is in one of the games that do, when there are any at its time.
  const named = (games: Map<string, number>, key: string, t: number) => key !== `${t} ` || ![...games].some(([k, x]) => x === t && k !== key);
  return new Map([...out].map(([league, games]) => [league, [...games].filter(([key, t]) => named(games, key, t)).map(([, t]) => t).sort((a, b) => a - b)]));
}

const timeOf = (iso: string | null | undefined): number | null => {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) ? t : null;
};

const monthLeft = (st: SourceState, now: number): MonthLeft => ({ now, remaining: remaining("sgo", st, false), spentToday: st.spentToday, resetsAt: monthEnd(now) });

/** What to look up at SportsGameOdds: games the desk has lines for and doesn't know yet, or by hand all of the next 12 hours'. */
function sgoToFind(st: SourceState, feeds: ExtraFeed[], wanted: Wanted, now: number, manual: boolean): (Stretch & { l: (typeof SGO_LEAGUES)[number] })[] {
  let room = manual ? (remaining("sgo", st, true) ?? Infinity) : leftToday(monthLeft(st, now));
  return SGO_LEAGUES.flatMap((l) => {
    const starts = wanted.get(l.league);
    if (!starts) return [];
    const lookedAt = timeOf(st.read[l.league]);
    const known = feeds.filter((f) => f.league === l.league).flatMap(gamesIn);
    const stretch = !manual
      ? gamesToFind({ now, starts, known, until: timeOf(st.until?.[l.league]), lookedAt })
      : lookedAt != null && now - lookedAt < MANUAL_MIN_MS
        ? null
        : wholeLeague(now);
    if (!stretch) return [];
    // A whole league costs about what it did last time, part of one a game for each start or more.
    const cost = stretch.whole ? (st.cost[l.league] ?? 8) : Math.max(1, starts.filter((t) => t > stretch.from && t < stretch.to).length);
    if (cost > room) return [];
    room -= cost;
    return [{ ...stretch, l }];
  });
}

/** What PropLine leaves for the other two sources to price: `covered` are the leagues it has. */
interface Rest {
  wanted: Wanted;
  covered: ReadonlySet<string>;
}

/** The known games to read again by themselves now. PropLine's prices are newer than these can be. */
const sgoToRead = (state: State, feeds: ExtraFeed[], rest: Rest, now: number): GameClock[] =>
  gamesToRead(knownGames(feeds, rest), timeOf(state.oddspapi.boardAt), monthLeft(state.sgo, now));

const knownGames = (feeds: ExtraFeed[], { wanted, covered }: Rest): GameClock[] => feeds.filter((f) => wanted.has(f.league) && !covered.has(f.league)).flatMap(gamesIn);

/** The last try failed moments ago, or the source said to wait. */
const holdOff = (st: SourceState, now: number) =>
  (st.error != null && now - (timeOf(st.lastAttemptAt) ?? 0) < RETRY_MS) || (timeOf(st.retryAfter) ?? 0) > now;

/** Whether SportsGameOdds has anything to read now. */
const sgoDue = (state: State, feeds: ExtraFeed[], rest: Rest, now: number, manual: boolean): boolean =>
  manual
    ? (timeOf(state.sgo.retryAfter) ?? 0) <= now && sgoToFind(state.sgo, feeds, uncovered(rest), now, true).length > 0
    : !holdOff(state.sgo, now) && (sgoToFind(state.sgo, feeds, rest.wanted, now, false).length > 0 || sgoToRead(state, feeds, rest, now).length > 0);

const uncovered = ({ wanted, covered }: Rest): Wanted => new Map([...wanted].filter(([league]) => !covered.has(league)));

/**
 * The leagues to read Pinnacle's prices for. One request reads them all, and goes with PrizePicks' board:
 * that's when the desk sees every number. By the soonest game's clock, the first games of a night took the
 * day's requests and the rest got none: replayed on Nov 1 to Dec 19, 2026, 44% of the games on a board had a
 * Pinnacle price that counted, and 81% this way.
 */
function oddsPapiDue(st: SourceState, wanted: Wanted, now: number, manual: boolean, catalogueCost: number) {
  const tours = ODDSPAPI_TOURNAMENTS.filter((t) => wanted.has(t.league));
  if (tours.length === 0) return [];
  const cost = 1 + catalogueCost;
  const last = Math.max(...tours.map((t) => timeOf(st.read[t.league]) ?? 0));
  if (manual) return now - last >= MANUAL_MIN_MS && (remaining("oddspapi", st, true) ?? Infinity) >= cost ? tours : [];
  const tried = Math.max(last, timeOf(st.lastAttemptAt) ?? 0);
  return justSeen(st.boardAt, now) && Date.parse(st.boardAt!) - tried >= PINNACLE_GAP_MS && pinnacleLeft(st, now) >= cost ? tours : [];
}

const sharesOn = (st: SourceState, now: number) => (st.tennisDay === gameDay(new Date(now).toISOString()) ? TENNIS_DAY : SHARES);

/** Requests today still has for Pinnacle in the other leagues. */
function pinnacleLeft(st: SourceState, now: number): number {
  const { board, tennis } = sharesOn(st, now);
  return Math.floor(todaysRequests(st, 1 - board - tennis, now)) - Math.max(0, st.spentToday - (st.boardToday ?? 0) - (st.tennisToday ?? 0));
}

/** Requests a share of the month allows today, on a busy day. */
function todaysRequests(st: SourceState, share: number, now: number): number {
  const left = remaining("oddspapi", st, false);
  if (left == null) return 1;
  const daysLeft = Math.max(1, (monthEnd(now) - now) / 86_400_000);
  return Math.min(left, ((left + st.spentToday) / daysLeft) * share * BUSY_DAY);
}

/** Times PrizePicks' board may still be read today. */
const boardReadsLeft = (st: SourceState, now: number): number => Math.max(0, Math.floor(todaysRequests(st, sharesOn(st, now).board, now)) - (st.boardToday ?? 0));

// ---------------------------------------------------------------------------
// Reading.

/** What to ask SportsGameOdds for: both sides of every stat the desk prices, from its six sportsbooks. Each one's opening number comes free with its price, and shows which lines have moved. */
const sgoAsk = (sport: (typeof SGO_LEAGUES)[number]["sport"]) => ({
  oddID: sgoOddIds(sport).join(","),
  includeOpposingOdds: "true",
  includeOpenCloseOdds: "true",
  bookmakerID: SGO_BOOKS.join(","),
});

/** Reads what's due (see sgoToFind and sgoToRead), or by hand every game of the wanted leagues PropLine doesn't have. */
async function readSgo(state: State, rest: Rest, now: number, manual: boolean) {
  const wanted = manual ? uncovered(rest) : rest.wanted;
  const st = state.sgo;
  const key = keyFor("sgo");
  if (!key) return;
  roll(st, now);
  let feeds = await readFeeds("sgo");
  if (!sgoDue(state, feeds, rest, now, manual)) return;
  // The source's own count first (free), so use elsewhere this month counts before deciding.
  await sgoUsage(st, key, now);
  if (!sgoDue(state, feeds, rest, now, manual)) return;
  const at = new Date(now).toISOString();
  st.lastAttemptAt = at;
  const fresh = new Map<string, ExtraFeed>();
  const take = (feed: ExtraFeed) => {
    fresh.set(feed.league, feed);
    feeds = [...feeds.filter((f) => f.league !== feed.league), feed];
  };
  const before = st.used;
  const whole: string[] = [];
  let units = 0;
  await asking(st, now, async () => {
    for (const { l, from, to, whole: all } of sgoToFind(st, feeds, wanted, now, manual)) {
      const events: unknown[] = [];
      let cost = 0;
      let cursor: string | null = null;
      for (let page = 0; page < 4; page++) {
        const q = new URLSearchParams({
          leagueID: l.id,
          oddsAvailable: "true",
          started: "false",
          ...(all ? {} : { startsAfter: new Date(from).toISOString() }),
          startsBefore: new Date(to).toISOString(),
          ...sgoAsk(l.sport),
          limit: "50",
        });
        if (cursor) q.set("cursor", cursor);
        const got = await askSgo(st, key, q, now);
        cost += got.units;
        events.push(...got.events);
        cursor = got.events.length >= 50 ? got.cursor : null;
        if (!cursor) break;
        await sleep(300);
      }
      units += cost;
      if (all) {
        st.cost[l.league] = cost;
        whole.push(l.league);
      }
      const had = all ? undefined : feeds.find((f) => f.league === l.league);
      take(withGames(had ?? { source: "sgo", league: l.league, fetchedAt: at, props: [] }, answers(events, l), [], at));
      st.read[l.league] = at;
      st.until = { ...st.until, [l.league]: new Date(Math.max(to, timeOf(st.until?.[l.league]) ?? 0)).toISOString() };
      await sleep(300);
    }
    if (!manual) {
      const again = await readGames(st, key, feeds, sgoToRead(state, feeds, rest, now), now, take);
      units += again.units;
    }
  });
  if (fresh.size) await saveFeeds("sgo", [...fresh.values()]);
  const counted = await sgoUsage(st, key, now);
  // It counted more than the desk did for this read: expect the same next time (at most 3 times as much).
  if (before != null && counted != null && counted > 0 && units > 0) {
    const scale = Math.min(3, (units + counted) / units);
    for (const l of whole) st.cost[l] = Math.ceil(st.cost[l]! * scale);
  }
}

/** Runs some SportsGameOdds requests, noting how they went. What was read before one failed still counts. */
async function asking(st: SourceState, now: number, run: () => Promise<void>) {
  try {
    await run();
    st.error = null;
    st.retryAfter = null;
  } catch (err) {
    if (!(err instanceof SourceError)) throw err;
    st.error = err.info;
    if (err.status === 429) st.retryAfter = new Date(now + (err.retryAfterMs ?? 15 * 60_000)).toISOString();
  }
}

/** One page of games. Each one in an answer counts once; an empty answer still counts one. */
async function askSgo(st: SourceState, key: string, q: URLSearchParams, now: number): Promise<{ events: unknown[]; cursor: string | null; units: number }> {
  const body = (await getJson("sgo", `${SGO_BASE}/events?${q}`, key, { "x-api-key": key })) as { data?: unknown[]; nextCursor?: string | null };
  const events = Array.isArray(body?.data) ? body.data : [];
  const units = Math.max(1, events.length);
  spend(st, units, now);
  return { events, cursor: typeof body?.nextCursor === "string" && body.nextCursor ? body.nextCursor : null, units };
}

const answers = (events: unknown[], l: (typeof SGO_LEAGUES)[number]) => events.flatMap((e) => sgoGame(e, l.league, l.sport) ?? []);

/** Reads these games by themselves, a unit each, into their leagues' saved reads. The rest of a league keeps its prices. */
async function readGames(
  st: SourceState,
  key: string,
  feeds: ExtraFeed[],
  games: { id: string; league: string }[],
  now: number,
  take: (feed: ExtraFeed) => void,
): Promise<{ units: number; read: number }> {
  const at = new Date(now).toISOString();
  const done = { units: 0, read: 0 };
  for (const l of SGO_LEAGUES) {
    const ids = games.filter((g) => g.league === l.league).map((g) => g.id).slice(0, 50);
    const feed = feeds.find((f) => f.league === l.league);
    if (!feed || ids.length === 0) continue;
    const got = await askSgo(st, key, new URLSearchParams({ eventIDs: ids.join(","), ...sgoAsk(l.sport), limit: String(ids.length) }), now);
    const answer = answers(got.events, l);
    take(withGames(feed, answer, ids, at));
    done.units += got.units;
    done.read += answer.length;
  }
  return done;
}

/** The games that would be read again for these lines now. */
function gamesDue(st: SourceState, feeds: ExtraFeed[], lines: Again[], now: number) {
  if (Date.parse(st.retryAfter ?? "") > now) return [];
  const left = Math.floor(remaining("sgo", st, false) ?? 0);
  return againNow(gamesAgain(indexFeeds(feeds, now), lines, now), { today: st.againToday ?? 0, left, asked: st.againAt ?? {}, now });
}

/** These lines' leagues, and how old each one's prices have to be before they're read again. */
function leaguesAgain(lines: Again[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const { league, after } of lines) out.set(league.toUpperCase(), Math.min(after, out.get(league.toUpperCase()) ?? Infinity));
  return out;
}

/** Whether reading these lines' games again would read anything. Reads only the saved state. */
export async function againDue(lines: Again[], now = Date.now()): Promise<boolean> {
  if (lines.length === 0) return false;
  if (await propLineOn(now)) return propLineDue(new Map(), { now: leaguesAgain(lines) }, now);
  if (!keyFor("sgo")) return false;
  const st = (await readState()).sgo;
  roll(st, now);
  return gamesDue(st, await readFeeds("sgo"), lines, now).length > 0;
}

/**
 * Reads the sportsbooks again for these lines: their leagues, from PropLine. Without it their games alone, one
 * SportsGameOdds unit a game: the first lines' first, up to the day's room. The rest of the league then keeps its
 * prices, and is read again when it was going to be. True when any game's prices are new.
 */
export async function rereadGames(lines: Again[]): Promise<boolean> {
  if (lines.length === 0) return false;
  if (await propLineOn()) return refreshPropLine(new Map(), { now: leaguesAgain(lines) });
  const key = keyFor("sgo");
  if (!key) return false;
  await Promise.all([inflight, finishing]);
  const done = await withLock("books-read", 15 * 60_000, async () => {
    const state = await readState();
    const st = state.sgo;
    const now = Date.now();
    roll(st, now);
    const feeds = await readFeeds("sgo");
    const games = gamesDue(st, feeds, lines, now);
    if (games.length === 0) return false;
    // Noted before asking: one that fails would otherwise be asked for again on every page load.
    const at = new Date(now).toISOString();
    st.againAt = { ...st.againAt, ...Object.fromEntries(games.map((g) => [g.id, at])) };
    await writeJson(STATE_KEY, state);
    const fresh: ExtraFeed[] = [];
    let read = 0;
    st.lastAttemptAt = at;
    await asking(st, now, async () => {
      const got = await readGames(st, key, feeds, games, now, (f) => fresh.push(f));
      st.againToday = (st.againToday ?? 0) + got.units;
      read = got.read;
    });
    if (fresh.length) await saveFeeds("sgo", fresh);
    await writeJson(STATE_KEY, state);
    return read > 0;
  }).catch(() => null);
  return done === true;
}

/** SportsGameOdds' own usage count (free to read). Returns what it counted beyond the desk, or null when unread. */
async function sgoUsage(st: SourceState, key: string, now: number): Promise<number | null> {
  try {
    const u = (await getJson("sgo", `${SGO_BASE}/account/usage`, key, { "x-api-key": key })) as {
      data?: { rateLimits?: Record<string, Record<string, unknown>> };
    };
    const month = u?.data?.rateLimits?.["per-month"];
    const used = Number(month?.["current-entities"]);
    const limit = Number(month?.["max-entities"]);
    if (Number.isFinite(limit) && limit > 0) st.limit = limit;
    return Number.isFinite(used) ? settleUsage(st, used, now) : null;
  } catch {
    // Keep counting here until the next check.
    return null;
  }
}

/** One OddsPapi request, and the pause it wants before the next. */
async function askOddsPapi(key: string, path: string, params: Record<string, string> = {}): Promise<unknown> {
  try {
    return await getJson("oddspapi", `${OP_BASE}${path}?${new URLSearchParams({ ...params, apiKey: key })}`, key);
  } finally {
    await sleep(OP_SPACING_MS);
  }
}

/** OddsPapi's own count (free to read, and never counted). */
async function oddsPapiUsage(st: SourceState, key: string, now: number): Promise<void> {
  try {
    const a = (await askOddsPapi(key, "/account")) as { subscriptions?: { is_active?: boolean; request_count?: number; request_limit?: number }[] };
    const sub = a?.subscriptions?.find((s) => s.is_active);
    if (sub && Number.isFinite(sub.request_count)) settleUsage(st, sub.request_count!, now);
    if (sub && Number.isFinite(sub.request_limit)) st.limit = sub.request_limit!;
  } catch {
    // Keep counting here until the next check.
  }
}

/** OddsPapi's list of markets: what the numbers in its answers stand for. */
interface Markets {
  fetchedAt: string;
  catalogue: OddsPapiCatalogue;
  tennis?: TennisCatalogue;
}

/** The list as saved. Null when it has to be read first: there's none, it's a month old, or a day old and an answer didn't fit it. */
async function savedMarkets(st: SourceState, now: number): Promise<Markets | null> {
  const saved = await readJson<Markets>(CATALOGUE_KEY);
  const age = now - (timeOf(saved?.fetchedAt) ?? 0);
  return age > (st.staleCatalogue ? CATALOGUE_RECHECK_MS : CATALOGUE_MAX_AGE_MS) ? null : saved;
}

/** Reads the list of markets, one request, and keeps it. */
async function readMarkets(st: SourceState, key: string, now: number): Promise<Required<Markets>> {
  const all = await askOddsPapi(key, "/markets").finally(() => spend(st, 1, now));
  const markets = { fetchedAt: new Date(now).toISOString(), catalogue: compactCatalogue(all), tennis: tennisCatalogue(all) };
  await writeJson(CATALOGUE_KEY, markets);
  st.staleCatalogue = false;
  return markets;
}

async function readOddsPapi(st: SourceState, wanted: Wanted, now: number, manual: boolean) {
  const key = keyFor("oddspapi");
  if (!key || (st.retryAfter && Date.parse(st.retryAfter) > now)) return;
  roll(st, now);
  const markets = await savedMarkets(st, now);
  const tours = oddsPapiDue(st, wanted, now, manual, markets ? 0 : 1);
  if (tours.length === 0) return;
  st.lastAttemptAt = new Date(now).toISOString();
  try {
    const { catalogue } = markets ?? (await readMarkets(st, key, now));
    const raw = await askOddsPapi(key, "/odds-by-tournaments", { tournamentIds: tours.map((t) => t.id).join(","), bookmaker: ODDSPAPI_BOOK }).finally(() => spend(st, 1, now));
    const parsed = oddsPapiProps(raw, catalogue, ODDSPAPI_BOOK, now);
    if (parsed.newMarkets > 0) st.staleCatalogue = true;
    const at = new Date(now).toISOString();
    for (const t of tours) st.read[t.league] = at;
    await saveFeeds(
      "oddspapi",
      tours.map((t) => ({ source: "oddspapi", league: t.league, fetchedAt: at, props: parsed.props.filter((p) => p.league === t.league) })),
    );
    st.error = null;
    st.retryAfter = null;
  } catch (err) {
    if (!(err instanceof SourceError)) throw err;
    st.error = err.info;
    if (err.status === 429) st.retryAfter = new Date(now + (err.retryAfterMs ?? 10 * 60_000)).toISOString();
  }
  await oddsPapiUsage(st, key, now);
}

// ---------------------------------------------------------------------------
// PrizePicks' whole board (see lib/full-board).

/** The board as last read, without games under way. Each league by whichever source saw it last. */
export async function readFullBoard(now = Date.now()): Promise<FullBoard> {
  const out: FullBoard = {};
  for (const saved of [await propLineBoard(), (await readBig<FullBoard>(BOARD_KEY)) ?? {}]) {
    for (const [league, read] of Object.entries(saved)) {
      const newest = newestOf(read);
      if (now - Date.parse(newest) > BOARD_KEEP_MS || (out[league] && newestOf(out[league]) >= newest)) continue;
      const ahead = <T extends { startsAt: string; at?: string }>(xs: T[]) => xs.filter((x) => Date.parse(x.startsAt) > now && now - Date.parse(x.at ?? read.at) <= BOARD_KEEP_MS);
      out[league] = { ...read, offers: ahead(read.offers), ...(read.promos ? { promos: ahead(read.promos) } : {}) };
    }
  }
  return out;
}

/**
 * Times the board may still be read today, and when it last was. `live`: PropLine or its spare has it for these
 * leagues, read along with the prices, so there's no counting. Reads only the saved state.
 */
export async function boardAllowance(now = Date.now()): Promise<{ left: number; last: number | null; live?: ReadonlySet<string> }> {
  const live = await boardsAlong(now);
  if (live) {
    const reads = Object.values(await propLineBoard()).map((b) => Date.parse(newestOf(b)));
    return { left: Infinity, last: reads.length ? Math.max(...reads) : null, live };
  }
  if (!keyFor("oddspapi")) return { left: 0, last: null };
  const st = (await readState()).oddspapi;
  roll(st, now);
  const last = Date.parse(st.boardAt ?? "");
  const blocked = Boolean(st.retryAfter && Date.parse(st.retryAfter) > now);
  return { left: blocked ? 0 : boardReadsLeft(st, now), last: Number.isFinite(last) ? last : null };
}

/** Whether a game is close enough for the board to be worth one of today's reads. */
export async function fullBoardDue(starts: Iterable<number>, now = Date.now()): Promise<boolean> {
  const { left, last, live } = await boardAllowance(now);
  return !live && boardDue({ starts, last, left, now });
}

/**
 * Reads PrizePicks' board, without a PrizePicks credit: these leagues' from PropLine, or else every league's
 * at once with one OddsPapi request. The spare goes by its own clock, so there's none to be had from it here. True when
 * it was read just now, by this desk or another one sharing the folder.
 */
export async function refreshFullBoard(leagues: Iterable<string> = []): Promise<boolean> {
  if (await propLineOn()) return refreshPropLine(new Map(), { now: new Map([...leagues].map((l) => [l.toUpperCase(), 0])) });
  if (await boardsAlong()) return false;
  const key = keyFor("oddspapi");
  if (!key) return false;
  await inflight;
  const done = await withLock("books-read", 15 * 60_000, async () => {
    const state = await readState();
    const st = state.oddspapi;
    const now = Date.now();
    roll(st, now);
    if (now - (Date.parse(st.boardAt ?? "") || 0) < BOARD_GAP_MS) return true;
    if (st.retryAfter && Date.parse(st.retryAfter) > now) return false;
    // Nothing read yet: how much the key has left, then what its numbers stand for. Pinnacle's prices come after the board.
    if (st.used == null) {
      await oddsPapiUsage(st, key, now);
      await writeJson(STATE_KEY, state);
    }
    if (boardReadsLeft(st, now) < 1) return false;
    let read = false;
    try {
      const { catalogue } = (await savedMarkets(st, now)) ?? (await readMarkets(st, key, now));
      const raw = await askOddsPapi(key, "/odds-by-tournaments", { tournamentIds: ODDSPAPI_TOURNAMENTS.map((t) => t.id).join(","), bookmaker: ODDSPAPI_BOARD }).finally(() => {
        spend(st, 1, now);
        st.boardToday = (st.boardToday ?? 0) + 1;
      });
      const at = new Date(now).toISOString();
      const offers = boardOffers(raw, catalogue, ODDSPAPI_BOARD, now);
      // An empty answer says nothing about what's up: the last one stands, and the list of markets may be out of date.
      if (offers.length === 0) st.staleCatalogue = true;
      else {
        const board: FullBoard = { ...(await readJson<FullBoard>(BOARD_KEY)) };
        for (const t of ODDSPAPI_TOURNAMENTS) board[t.league] = { at, offers: offers.filter((o) => o.league === t.league) };
        await writeJson(BOARD_KEY, board);
        st.boardAt = at;
        read = true;
      }
    } catch (err) {
      if (!(err instanceof SourceError)) throw err;
      st.error = err.info;
      if (err.status === 429) st.retryAfter = new Date(now + (err.retryAfterMs ?? 10 * 60_000)).toISOString();
    }
    await writeJson(STATE_KEY, state);
    return read;
  }).catch(() => null);
  return done === true;
}

// ---------------------------------------------------------------------------
// Tennis (see lib/tennis).

type Line = { league: string; startsAt: string | null; player: string };
const tennisLines = (lines: Line[], now: number) =>
  lines.filter((l) => l.league.toUpperCase() === TENNIS && Date.parse(l.startsAt ?? "") > now && Date.parse(l.startsAt ?? "") <= now + TENNIS_AHEAD_MS);

/** Whether tennis is worth a look now: PrizePicks' free list has matches, one starts soon, and today's share has room. */
export async function tennisDue(lines: Line[], now = Date.now()): Promise<boolean> {
  const tennis = tennisLines(lines, now);
  if (!keyFor("oddspapi") || tennis.length === 0 || inflight) return false;
  if (Math.min(...tennis.map((l) => Date.parse(l.startsAt!))) - now > TENNIS_LEAD_MS) return false;
  const st = (await readState()).oddspapi;
  roll(st, now);
  st.tennisDay = st.day;
  if (now - (Date.parse(st.tennisAt ?? "") || 0) < TENNIS_GAP_MS || Date.parse(st.retryAfter ?? "") > now) return false;
  return todaysRequests(st, TENNIS_DAY.tennis, now) - (st.tennisToday ?? 0) >= TENNIS_COST;
}

/**
 * Reads the tennis matches PrizePicks has lines on: its lines, and two books' prices for the tournaments
 * with the most of them. Four OddsPapi requests, and a fifth the first time, for the list of markets.
 */
export async function refreshTennis(lines: Line[]): Promise<void> {
  const key = keyFor("oddspapi");
  if (!key) return;
  await inflight;
  await withLock("books-read", 15 * 60_000, async () => {
    const state = await readState();
    const st = state.oddspapi;
    const now = Date.now();
    roll(st, now);
    st.tennisDay = st.day;
    if (now - (Date.parse(st.tennisAt ?? "") || 0) < TENNIS_GAP_MS) return;
    st.tennisAt = new Date(now).toISOString();
    const counted = <T>(asked: Promise<T>): Promise<T> => asked.finally(() => (st.tennisToday = (st.tennisToday ?? 0) + 1));
    const call = (path: string, params: Record<string, string>) => counted(askOddsPapi(key, path, params).finally(() => spend(st, 1, now)));
    try {
      const markets = (await savedMarkets(st, now))?.tennis ?? (await counted(readMarkets(st, key, now))).tennis;
      const until = new Date(now + TENNIS_AHEAD_MS).toISOString();
      const fixtures = tennisFixtures(
        await call("/fixtures", { sportId: String(TENNIS_SPORT), from: new Date(now).toISOString(), to: until, statusId: "0", hasOdds: "true", bookmakers: ODDSPAPI_BOARD }),
        now,
      );
      const count = new Map<number, number>();
      for (const f of fixtures) count.set(f.tournament, (count.get(f.tournament) ?? 0) + 1);
      const tournamentIds = [...count].sort((a, b) => b[1] - a[1]).slice(0, TENNIS_TOURNAMENTS).map(([id]) => id);
      if (tournamentIds.length) {
        const ask = (bookmaker: string) => call("/odds-by-tournaments", { tournamentIds: tournamentIds.join(","), bookmaker });
        const listed = new Set(tennisLines(lines, now).map((l) => playerKey(l.player)));
        const offers = tennisOffers(await ask(ODDSPAPI_BOARD), markets, fixtures, ODDSPAPI_BOARD, now, listed);
        const prices: ExtraFeed["props"][] = [];
        for (const book of TENNIS_BOOKS) prices.push(tennisProps(await ask(book), markets, fixtures, book, now));
        const at = new Date(now).toISOString();
        await saveFeeds("oddspapi", [{ source: "oddspapi", league: TENNIS, fetchedAt: at, props: joinProps(prices) }]);
        await writeJson(BOARD_KEY, { ...(await readJson<FullBoard>(BOARD_KEY)), [TENNIS]: { at, offers } });
      }
    } catch (err) {
      if (!(err instanceof SourceError)) throw err;
      st.error = err.info;
      if (err.status === 429) st.retryAfter = new Date(now + (err.retryAfterMs ?? 10 * 60_000)).toISOString();
    }
    await writeJson(STATE_KEY, state);
  }).catch(() => null);
}

/** How many finished games may be read now without eating into the day's live prices. */
function learnRoom(st: SourceState, now: number): number {
  const left = remaining("sgo", st, false);
  if (left == null) return 0;
  const daysLeft = Math.max(1, (monthEnd(now) - now) / 86_400_000);
  const share = LEARN_SHARE * ((left + st.spentToday) / daysLeft) - (st.learnedToday ?? 0);
  return Math.floor(Math.min(left - LEARN_KEEP, share));
}

export type FinishedRead =
  | { status: "read"; games: number; props: FinishedProp[] }
  /** Nothing was read: no room left today, another program has the read lock, or the source failed. */
  | { status: "no_room" | "busy" | "failed" | "not_configured" };

/**
 * One league's finished games for one game day (US Eastern), with each book's opening and
 * closing price and the players' numbers: one unit per game, and SportsGameOdds keeps past
 * games, so a day missed can be read later. `games` is how many to expect; a day is read
 * whole or not at all, since reading part of it would pay for those games twice. A read of
 * live prices already under way finishes first.
 */
export function readFinishedDay(league: string, day: string, games: number): Promise<FinishedRead> {
  const key = keyFor("sgo");
  const l = SGO_LEAGUES.find((x) => x.league === league);
  if (!key || !l) return Promise.resolve({ status: "not_configured" });
  if (finishing) return Promise.resolve({ status: "busy" });
  const run = (async () => {
    await inflight;
    return readFinished(key, l, day, games);
  })().finally(() => {
    finishing = null;
  });
  finishing = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** A finished day's props already read, for free. Null when that day hasn't been. */
export const finishedProps = async (league: string, day: string): Promise<FinishedProp[] | null> => (await readJson<FinishedDay>(`${FINISHED}${day}-${league}`))?.props ?? null;

async function readFinished(key: string, l: (typeof SGO_LEAGUES)[number], day: string, games: number): Promise<FinishedRead> {
  const had = await readJson<FinishedDay>(`${FINISHED}${day}-${l.league}`);
  if (had) return { status: "read", ...had };
  let out: FinishedRead = { status: "busy" };
  await withLock("books-read", 15 * 60_000, async () => {
    const state = await readState();
    const st = state.sgo;
    const now = Date.now();
    roll(st, now);
    if (st.retryAfter && Date.parse(st.retryAfter) > now) {
      out = { status: "failed" };
      return;
    }
    // The source's own count first (free), so use elsewhere this month counts before deciding.
    await sgoUsage(st, key, now);
    if (learnRoom(st, now) < Math.max(1, games)) {
      out = { status: "no_room" };
      await writeJson(STATE_KEY, state);
      return;
    }
    // Midnight to midnight, US Eastern standard time; the odd game listed across it is dropped below.
    const from = Date.parse(`${day}T05:00:00.000Z`);
    const props: FinishedProp[] = [];
    let read = 0;
    try {
      let cursor: string | null = null;
      for (let page = 0; page < 6; page++) {
        const q = new URLSearchParams({
          leagueID: l.id,
          finalized: "true",
          startsAfter: new Date(from - 1).toISOString(),
          startsBefore: new Date(from + 86_400_000).toISOString(),
          ...sgoAsk(l.sport),
          limit: "10",
        });
        if (cursor) q.set("cursor", cursor);
        const body = (await getJson("sgo", `${SGO_BASE}/events?${q}`, key, { "x-api-key": key })) as { data?: unknown[]; nextCursor?: string | null };
        const events = Array.isArray(body?.data) ? body.data : [];
        const units = Math.max(1, events.length);
        spend(st, units, now);
        st.learnedToday = (st.learnedToday ?? 0) + units;
        for (const e of events) {
          const got = sgoFinishedProps(e, l.league, l.sport).filter((p) => p.startsAt && gameDay(p.startsAt) === day);
          if (got.length) read += 1;
          props.push(...got);
        }
        cursor = typeof body?.nextCursor === "string" && body.nextCursor && events.length >= 10 ? body.nextCursor : null;
        if (!cursor) break;
        await sleep(FINISHED_SPACING_MS);
      }
      out = { status: "read", games: read, props };
      if (read > 0) await saveFinished(day, l.league, { games: read, props }, now);
    } catch (err) {
      if (!(err instanceof SourceError)) throw err;
      if (err.status === 429) st.retryAfter = new Date(now + (err.retryAfterMs ?? 15 * 60_000)).toISOString();
      out = { status: "failed" };
    }
    await writeJson(STATE_KEY, state);
  });
  return out;
}

async function saveFinished(day: string, league: string, d: FinishedDay, now: number) {
  await writeJson(`${FINISHED}${day}-${league}`, d);
  const oldest = `${FINISHED}${gameDay(new Date(now - FINISHED_DAYS * 86_400_000).toISOString())}`;
  for (const k of await listKeys(FINISHED)) if (k < oldest) await removeJson(k);
}

let inflight: Promise<void> | null = null;
/** A read of finished games under way: live reads wait for it, since both take the same lock. */
let finishing: Promise<void> | null = null;

/**
 * Reads whatever is due (or, with `manual`, everything wanted that wasn't just read): PropLine first,
 * then from the others what it doesn't have. One read at a time, across requests and processes: a second
 * call joins the first, and one that finds another process reading does nothing. What's due is decided
 * after taking the lock, from the saved state, so a read is never repeated. True when PropLine was read,
 * which brings PrizePicks' board along.
 */
export async function refreshExtraBooks(wanted: Wanted, ask: PropLineAsk = {}): Promise<boolean> {
  if (wanted.size === 0) return false;
  const live = await refreshPropLine(wanted, ask);
  await refreshMonthly(wanted, ask.manual === true);
  return live;
}

/** What PropLine can't give, from the sources with a monthly allowance. */
function refreshMonthly(wanted: Wanted, manual: boolean): Promise<void> {
  if (inflight) return inflight;
  if (!keyFor("sgo") && !keyFor("oddspapi")) return Promise.resolve();
  inflight = (async () => {
    try {
      await finishing;
      // A read is a handful of requests with 45-second timeouts; a lock older than 15 minutes is a crashed run.
      await withLock("books-read", 15 * 60_000, async () => {
        const state = await readState();
        const now = Date.now();
        const rest = { wanted, covered: await propLineCovers(now) };
        await readSgo(state, rest, now, manual);
        await readOddsPapi(state.oddspapi, uncovered(rest), now, manual);
        await writeJson(STATE_KEY, state);
      });
    } catch {
      // A failed read leaves the last prices in place; the error is saved per source when known.
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** True when an automatic read is due now for any source. Reads only the saved state. */
export async function extraBooksDue(wanted: Wanted, ask: PropLineAsk = {}, now = Date.now()): Promise<boolean> {
  if (!extraBooksConfigured() || wanted.size === 0) return false;
  if (await propLineDue(wanted, ask, now)) return true;
  if (inflight) return false;
  const state = await readState();
  roll(state.sgo, now);
  roll(state.oddspapi, now);
  const rest = { wanted, covered: await propLineCovers(now) };
  if (keyFor("sgo") && sgoDue(state, await readFeeds("sgo"), rest, now, false)) return true;
  const op = state.oddspapi;
  return Boolean(keyFor("oddspapi") && !((timeOf(op.retryAfter) ?? 0) > now) && oddsPapiDue(op, uncovered(rest), now, false, 0).length > 0);
}

// ---------------------------------------------------------------------------
// Health.

/** When a source is next read by itself, as things stand. */
function nextAt(source: Monthly, state: State, feeds: ExtraFeed[], rest: Rest, now: number): string | null {
  const st = state[source];
  const board = timeOf(state.oddspapi.boardAt);
  let at: number | null;
  if (source === "sgo") {
    at = sgoToFind(st, feeds, rest.wanted, now, false).length ? now : nextGameRead(knownGames(feeds, rest), board, monthLeft(st, now));
  } else {
    const left = uncovered(rest);
    const starts = ODDSPAPI_TOURNAMENTS.flatMap((t) => left.get(t.league) ?? []);
    at = pinnacleLeft(st, now) < 1 || boardReadsLeft(st, now) < 1 ? null : nextBoardAt(starts, board, now);
  }
  if (at == null) return null;
  // Never sooner than the wait after a failed try, or than the source asked after a rate limit.
  const wait = st.error ? (timeOf(st.lastAttemptAt) ?? 0) + RETRY_MS : 0;
  return new Date(Math.max(at, wait, timeOf(st.retryAfter) ?? 0)).toISOString();
}

/** Starts of the next hours' games that the sportsbooks have, one for each game, whether or not their prices have run out. Tennis aside. */
export async function pricedStarts(now = Date.now()): Promise<number[]> {
  const most = new Map<number, Map<string, number>>();
  for (const f of await allFeeds()) {
    if (f.league === TENNIS) continue;
    const games = gamesIn(f);
    // OddsPapi doesn't number its games: each of its starts is one.
    const starts = games.length ? games.map((g) => g.start) : [...new Set(f.props.flatMap((p) => timeOf(p.startsAt) ?? []))];
    for (const [t, same] of Map.groupBy(starts, (x) => x)) {
      if (t <= now || t > now + HORIZON_MS) continue;
      const at = most.get(t) ?? new Map<string, number>();
      // Two sources have the same games: the one that knows of more of them counts.
      most.set(t, at.set(f.league, Math.max(at.get(f.league) ?? 0, same.length)));
    }
  }
  return [...most].flatMap(([t, leagues]) => [...leagues.values()].flatMap((n) => Array<number>(n).fill(t)));
}

export async function extraBooksHealth(wanted: Wanted = new Map(), now = Date.now()): Promise<ExtraBooksHealth> {
  const state = await readState();
  const rest = { wanted, covered: await propLineCovers(now) };
  const sources: ExtraSourceHealth[] = await Promise.all([propLineHealth(wanted, now), spareHealth(wanted, now)]);
  for (const source of ["sgo", "oddspapi"] as const) {
    const st = state[source];
    roll(st, now);
    const feeds = await readFeeds(source);
    const configured = Boolean(keyFor(source));
    const leagues = feeds.map((f) => {
      const reads = gamesIn(f).filter((g) => g.start > now).map((g) => g.read);
      const [oldest, newest] = reads.length ? [Math.min(...reads), Math.max(...reads)] : [Date.parse(f.fetchedAt), Date.parse(f.fetchedAt)];
      return { league: f.league, fetchedAt: new Date(newest).toISOString(), oldestAt: new Date(oldest).toISOString(), props: f.props.length };
    });
    sources.push({
      source,
      label: SOURCE_LABEL[source],
      configured,
      fetchedAt: leagues.map((l) => l.fetchedAt).sort().pop() ?? null,
      leagues: leagues.sort((a, b) => a.league.localeCompare(b.league)),
      books: [...new Set(feeds.flatMap((f) => f.props.flatMap((p) => p.prices.map((x) => x.book))))].sort(),
      used: st.used,
      limit: st.limit ?? (configured ? DEFAULT_LIMIT[source] : null),
      unit: source === "sgo" ? "objects" : "requests",
      resetsAt: new Date(monthEnd(now)).toISOString(),
      nextAt: configured ? nextAt(source, state, feeds, rest, now) : null,
      error: st.error,
    });
  }
  return { sources, refreshing: inflight != null };
}
