import "server-only";
import type { AppLine } from "@/lib/apps";
import { SOURCE_LABEL, type ExtraFeed } from "@/lib/extra-books";
import { withGameReads, type FullBoard } from "@/lib/full-board";
import { withGames } from "@/lib/game-reads";
import { inAnswer, PARLAY_LEAGUES } from "@/lib/parlay";
import { PICK_DEFAULTS } from "@/lib/pick";
import {
  boardOf,
  joinShares,
  leaguesDue,
  listSplitter,
  namedAs,
  nextRead,
  PROPLINE_LEAGUES,
  propLineGame,
  propLineQuery,
  readEvery,
  RESERVE,
  type PropLineGame,
  type PropLineLeague,
  type PropLinePart,
  type ReadPlan,
} from "@/lib/propline";
import { canonStatKey } from "@/lib/research";
import { readBig, readJson, withLock, writeJson } from "@/lib/server/cache";
import { parlayDue, parlayHealth, parlayOn, readParlay, type Gap } from "@/lib/server/parlay";
import { askSource, lost, SourceError } from "@/lib/server/source-error";
import type { ApiErrorInfo, ExtraSourceHealth } from "@/lib/types";

/**
 * PropLine, read on the server: the sportsbooks' prices, PrizePicks' board and the other apps' lines, a
 * league to a request (see lib/propline for what's in one and how often it's asked for). While it answers
 * it's where the desk's prices come from, and the two monthly sources only do what it can't. When it
 * doesn't, for five minutes or because a day's requests are gone, ParlayAPI fills in a game at a time (see
 * lib/server/parlay): what it says of one is saved here, in place of what PropLine last had. The monthly
 * sources take over from both. The key stays on the server and out of logs.
 */

const BASE = "https://api.prop-line.com/v1";
const STATE = "books-propline";
const FEEDS = "books-propline-feeds";
const BOARD = "books-propline-board";
const APPS = "books-propline-apps";
const LOCK = "books-propline-read";
const DAY_LIMIT = 1000;
const TIMEOUT_S = 60;
const MIN = 60_000;
/** A lock older than this is a crashed run's: every league is read at once, and none takes longer than two timeouts. The spare goes before them. */
const STALE_MS = 5 * MIN;
/**
 * A league that takes PropLine too long is asked for in two shares of the stats, or in four when those do too, for the
 * next two hours. On Dec 23, 2026, with 15 NBA games on, everything in one was 110 MB: mostly 13 to 15 seconds, but
 * from 12:10 to 12:13 PM it failed after 40, twice. Two halves asked for together took 7 and 10.
 */
const MOST_SHARES = 4;
const SHARES_MS = 120 * MIN;
const SHARE_GAP_MS = 400;
/** After a try that failed, it's not asked again for this long. */
const RETRY_MS = MIN;
/** With nothing but failures for this long, the other sources take over. */
const GIVE_UP_MS = 5 * MIN;
/** Its own prices are a minute apart, so no league is read again sooner, whoever asks. */
const LEAST_MS = MIN;
/** A league read this recently has PropLine's prices to go by. In the quietest hours it's read every 20 minutes. */
const COVERS_MS = 25 * MIN;
/** Or the spare's, which reads a game once an hour until it's close. */
const SPARE_COVERS_MS = 75 * MIN;
/** The other apps' lines by themselves: a page waits for them, so not for long, and not for ones this new. */
const LINES_TIMEOUT_S = 4;
const LINES_LEAST_MS = 45_000;

interface State {
  /** When each league was last read. */
  read: Record<string, string>;
  /** Requests used today and allowed in a day, as its last answer said. A day ends at midnight UTC. */
  used: number | null;
  limit: number | null;
  resetsAt: string | null;
  lastAttemptAt: string | null;
  /** The first of the tries that have failed since one last worked, for any league and for each one that's failing. */
  failingSince: string | null;
  failing: Record<string, string>;
  /** When the spare last had prices for each league. */
  spare: Record<string, string>;
  retryAfter: string | null;
  error: ApiErrorInfo | null;
  /** The leagues asked for in shares, how many, and until when. */
  shares: Record<string, { of: number; until: string }>;
}
const EMPTY: State = { read: {}, used: null, limit: null, resetsAt: null, lastAttemptAt: null, failingSince: null, failing: {}, spare: {}, retryAfter: null, error: null, shares: {} };

const iso = (t: number) => new Date(t).toISOString();
const ms = (at: string | null | undefined) => {
  const t = Date.parse(at ?? "");
  return Number.isFinite(t) ? t : null;
};
const keyOf = () => process.env.PROPLINE_API_KEY?.trim() || null;
export const propLineConfigured = () => keyOf() != null;
const readState = async (): Promise<State> => ({ ...EMPTY, ...(await readJson<Partial<State>>(STATE)) });

const nextDay = (now: number) => {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
};
/** Requests left today. All of them once the last count was another day's. */
const leftToday = (st: State, now: number) => (st.limit ?? DAY_LIMIT) - ((ms(st.resetsAt) ?? 0) > now ? (st.used ?? 0) : 0);

/** When each league's games ahead start, ms. */
export type Starts = ReadonlyMap<string, readonly number[]>;

const sharesOf = (st: State, league: string, now: number): number => ((ms(st.shares[league]?.until) ?? 0) > now ? st.shares[league]!.of : 1);

const planOf = (st: State, starts: Starts, now: number, watched?: boolean): ReadPlan => ({
  now,
  starts,
  read: Object.fromEntries(Object.entries(st.read).map(([l, at]) => [l, ms(at) ?? undefined])),
  left: leftToday(st, now),
  resetsAt: Math.max(ms(st.resetsAt) ?? 0, 0) > now ? ms(st.resetsAt)! : nextDay(now),
  watched,
  requests: Object.fromEntries(Object.keys(st.shares).map((l) => [l, sharesOf(st, l, now)])),
});

const answering = (st: State, now: number) => leftToday(st, now) > RESERVE && !(st.failingSince && now - ms(st.failingSince)! >= GIVE_UP_MS);

/** Whether this league is the spare's for now. */
const givenUp = (st: State, league: string, now: number) => !answering(st, now) || now - (ms(st.failing[league]) ?? now) >= GIVE_UP_MS;

/** Whether PropLine is where prices come from now. */
export const propLineOn = async (now = Date.now()): Promise<boolean> => keyOf() != null && answering(await readState(), now);

/** The leagues whose PrizePicks board comes along with the prices now, PropLine's or the spare's. Null when neither answers. */
export async function boardsAlong(now = Date.now()): Promise<ReadonlySet<string> | null> {
  const from = (await propLineOn(now)) ? PROPLINE_LEAGUES : keyOf() && (await parlayOn(now)) ? PARLAY_LEAGUES : null;
  return from && new Set(from.map((l) => l.league));
}

/** The leagues it has prices for now, or its spare: the other sources needn't read those again. */
export async function propLineCovers(now = Date.now()): Promise<Set<string>> {
  const st = await readState();
  if (!keyOf()) return new Set();
  const own = answering(st, now) ? Object.entries(st.read).filter(([, at]) => now - (ms(at) ?? 0) <= COVERS_MS).map(([league]) => league) : [];
  const last = (league: string) => Math.max(ms(st.read[league]) ?? 0, ms(st.spare[league]) ?? 0);
  const spare = (await parlayOn(now)) ? PARLAY_LEAGUES.filter(({ league, enough }) => enough && givenUp(st, league, now) && now - last(league) <= SPARE_COVERS_MS).map((l) => l.league) : [];
  return new Set([...own, ...spare]);
}

export interface PropLineAsk {
  /** Someone has a page open, so reads come sooner. */
  watched?: boolean;
  /** Leagues to read before they're due, each once its last read is this old, ms. */
  now?: ReadonlyMap<string, number>;
  /** "Read now": every league with games, down to the last request. */
  manual?: boolean;
}

function toRead(st: State, starts: Starts, now: number, ask: PropLineAsk): PropLineLeague[] {
  if ((ms(st.retryAfter) ?? 0) > now || (st.error && !ask.manual && now - (ms(st.lastAttemptAt) ?? 0) < RETRY_MS)) return [];
  const left = leftToday(st, now);
  const ready = (l: string, after = 0) => now - (ms(st.read[l]) ?? 0) >= Math.max(after, LEAST_MS);
  if (ask.manual) return PROPLINE_LEAGUES.filter((l) => starts.has(l.league) && ready(l.league)).slice(0, Math.max(0, left));
  const due = new Set(leaguesDue(planOf(st, starts, now, ask.watched)).map((l) => l.league));
  if (left > RESERVE) for (const [l, after] of ask.now ?? []) if (ready(l, after)) due.add(l as PropLineLeague["league"]);
  return PROPLINE_LEAGUES.filter((l) => due.has(l.league));
}

/** Whether a read is due now, its own or the spare's. Reads only the saved state. */
export async function propLineDue(starts: Starts, ask: PropLineAsk = {}, now = Date.now()): Promise<boolean> {
  if (!keyOf() || inflight) return false;
  const st = await readState();
  return toRead(st, starts, now, ask).length > 0 || parlayDue(await gapsIn(st, starts, now), now);
}

/** What there is for the spare to fill in now: the leagues with games that PropLine has been given up on. */
async function gapsIn(st: State, starts: Starts, now: number): Promise<Gap[]> {
  const open = PARLAY_LEAGUES.filter(({ league }) => starts.has(league) && givenUp(st, league, now));
  if (open.length === 0) return [];
  const [feeds, board, apps] = await Promise.all([propLineFeeds(), propLineBoard(), propLineApps()]);
  return open.map((l) => ({ l, starts: starts.get(l.league)!, before: { feed: feeds.find((f) => f.league === l.league), offers: board[l.league]?.offers ?? [], apps: apps[l.league]?.lines ?? [] } }));
}

/** How often the soonest game's league is read now, ms. Null when no game is near enough, or PropLine isn't answering. */
export async function propLineEvery(starts: Starts, now = Date.now()): Promise<number | null> {
  const st = await readState();
  return keyOf() && answering(st, now) ? (readEvery(planOf(st, starts, now))[0]?.every ?? null) : null;
}

let inflight: Promise<boolean> | null = null;

/**
 * Reads the leagues that are due, all at once, and from the spare what PropLine can't. True when any was read. One
 * read at a time across requests and desks: a second call joins the first, and one that finds another desk reading does
 * nothing.
 */
export function refreshPropLine(starts: Starts, ask: PropLineAsk = {}): Promise<boolean> {
  const key = keyOf();
  if (!key) return Promise.resolve(false);
  inflight ??= withLock(LOCK, STALE_MS, () => readDue(key, starts, ask))
    .then((read) => read === true)
    .catch(() => false)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

async function readDue(key: string, starts: Starts, ask: PropLineAsk): Promise<boolean> {
  const st = await readState();
  // The spare first: PropLine can take a minute to fail once more.
  const filled = await fillIn(st, starts);
  const now = Date.now();
  const leagues = toRead(st, starts, now, ask);
  if (leagues.length === 0) return filled;
  const at = iso(now);
  st.lastAttemptAt = at;
  const answers = await Promise.allSettled(leagues.map((l) => readLeague(l, key, st, now)));
  const read = answers.flatMap((a, i) => (a.status === "fulfilled" ? [{ league: leagues[i]!.league, games: a.value }] : []));
  const failed = answers.flatMap((a) => (a.status === "rejected" ? [a.reason as unknown] : []));
  const why = failed.find((e): e is SourceError => e instanceof SourceError);
  if (failed.length && !why) throw failed[0];
  st.error = why?.info ?? null;
  st.retryAfter = why?.status === 429 ? iso(now + (why.retryAfterMs ?? RETRY_MS)) : null;
  st.failingSince = read.length ? null : (st.failingSince ?? at);
  const well = new Set<string>(read.map((r) => r.league));
  st.failing = Object.fromEntries([...Object.entries(st.failing), ...leagues.flatMap(({ league }) => (st.failing[league] ? [] : [[league, at] as const]))].filter(([league]) => !well.has(league)));
  if (read.length) {
    await save(read, at);
    for (const { league } of read) st.read[league] = at;
  }
  await writeJson(STATE, st);
  return filled || read.length > 0;
}

/** Reads what PropLine can't from the spare, and saves each game in place of what PropLine last had on it. */
async function fillIn(st: State, starts: Starts): Promise<boolean> {
  const now = Date.now();
  const gaps = await gapsIn(st, starts, now);
  const got = gaps.length ? await readParlay(gaps, now) : [];
  if (got.length === 0) return false;
  const at = iso(now);
  const [feeds, board, apps] = await Promise.all([propLineFeeds(), propLineBoard(), propLineApps()]);
  const lines: SavedApps = {};
  for (const { l, before } of gaps) {
    const own = got.filter((x) => x.g.league === l.league);
    if (own.length === 0) continue;
    const had = before.feed ?? { source: "propline", league: l.league, fetchedAt: at, props: [] };
    const read = own.map(({ g, game }) => ({ id: g.mine, startsAt: game.startsAt, readAt: at }));
    // An answer without any prices doesn't take away the ones there were: they run out by themselves.
    const answer = own.flatMap(({ g, game }) => (game.props.length ? [{ id: g.mine, startsAt: game.startsAt, props: game.props.map((p) => ({ ...p, source: "parlay" as const })) }] : []));
    feeds.splice(0, feeds.length, ...feeds.filter((f) => f.league !== l.league), withGames({ ...had, games: [...(had.games ?? []), ...read] }, answer, [], at));
    const priced = before.offers.flatMap((o) => (o.unpriced ? [] : [canonStatKey(o.stat)]));
    const reads = own.flatMap(({ g, game }) => {
      const read = boardOf([game], priced);
      return read ? [{ id: g.mine, read }] : [];
    });
    if (reads.length) board[l.league] = withGameReads(board[l.league], reads);
    lines[l.league] = { at, lines: [...(apps[l.league]?.lines ?? []).filter((a) => !own.some(({ g, game }) => inAnswer(a, g, game))), ...own.flatMap(({ game }) => game.apps)] };
    if (answer.length) st.spare = { ...st.spare, [l.league]: at };
  }
  await Promise.all([writeJson(FEEDS, feeds), writeJson(BOARD, board), saveApps(lines), writeJson(STATE, st)]);
  return true;
}

let reading: Promise<boolean> | null = null;

/**
 * Reads only the other apps' lines, in these leagues: for someone who has just opened a page. An app moves a good
 * number within minutes, and what the last whole read saw is up to five minutes old. A request a league, and half a
 * second. True when there are new ones; when it fails, what was read before stands.
 */
export function refreshAppLines(leagues: Iterable<string>): Promise<boolean> {
  const key = keyOf();
  if (!key) return Promise.resolve(false);
  const wanted = new Set(leagues);
  reading ??= withLock(`${APPS}-read`, MIN, () => readLines(key, wanted))
    .then((read) => read === true)
    .catch(() => false)
    .finally(() => {
      reading = null;
    });
  return reading;
}

async function readLines(key: string, wanted: ReadonlySet<string>): Promise<boolean> {
  const now = Date.now();
  const [st, saved] = [await readState(), await propLineApps()];
  if (!answering(st, now)) return false;
  const ahead = ({ startsAt }: AppLine) => Date.parse(startsAt) > now && Date.parse(startsAt) - now <= PICK_DEFAULTS.horizonHours * 3_600_000;
  const due = PROPLINE_LEAGUES.filter(({ league }) => wanted.has(league) && saved[league]?.lines.some(ahead) && now - (ms(saved[league].at) ?? 0) >= LINES_LEAST_MS);
  // Its count of the day's requests comes with the next whole read as well, so it isn't saved from here.
  const answers = await Promise.allSettled(due.map(async (l) => [l.league, await ask(l, key, st, now, { appsOnly: true })] as const));
  const read = answers.flatMap((a) => (a.status === "fulfilled" ? [a.value] : []));
  if (read.length) await saveApps(Object.fromEntries(read.map(([league, games]) => [league, { at: iso(now), lines: namedAs(games.flatMap((g) => g.apps), saved[league]!.lines) }])));
  return read.length > 0;
}

/** Saves the apps' lines, a league at a time. The two kinds of reads can end together, so each waits its turn, and a whole one that began first doesn't put older lines back. */
async function saveApps(read: SavedApps): Promise<void> {
  const save = async () => {
    const had = await propLineApps();
    await writeJson(APPS, { ...had, ...Object.fromEntries(Object.entries(read).filter(([league, { at }]) => !((had[league]?.at ?? "") > at))) });
    return true;
  };
  for (let i = 0; i < 40; i += 1) {
    if (await withLock(`${APPS}-save`, 10_000, save)) return;
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** It didn't get everything together in time, or not all of it across: less at once may make it. */
const tooMuch = (err: unknown) => err instanceof SourceError && (err.status === 504 || err.status === 524 || err.info.code === "timeout" || err.info.code === "cut_short");

/** One league's games, with everything on them. */
async function readLeague(l: PropLineLeague, key: string, st: State, now: number): Promise<PropLineGame[]> {
  // PropLine takes ten requests at once and then five a second, and the other leagues are being read too.
  const share = async (at: number, of: number) => {
    await new Promise((r) => setTimeout(r, at * SHARE_GAP_MS));
    return ask(l, key, st, now, { share: { at, of } });
  };
  const inShares = async (of: number) => (of === 1 ? ask(l, key, st, now) : joinShares(await Promise.all(Array.from({ length: of }, (_, at) => share(at, of)))));
  const of = sharesOf(st, l.league, now);
  try {
    return await inShares(of);
  } catch (err) {
    if (!tooMuch(err) || of >= MOST_SHARES) throw err;
    st.shares = { ...st.shares, [l.league]: { of: of * 2, until: iso(now + SHARES_MS) } };
    return inShares(of * 2);
  }
}

/** One answer's games, each taken out of it as it arrives. */
async function ask(l: PropLineLeague, key: string, st: State, now: number, part: PropLinePart = {}): Promise<PropLineGame[]> {
  const timeout = part.appsOnly ? LINES_TIMEOUT_S : TIMEOUT_S;
  let res: Response;
  try {
    res = await askSource("propline", `${BASE}${propLineQuery(l, part)}`, key, { "x-api-key": key }, timeout);
  } catch (err) {
    // Out of requests for the day: it says when there are more.
    if (err instanceof SourceError && err.status === 429 && (err.retryAfterMs ?? 0) > 10 * MIN) {
      st.used = st.limit ?? DAY_LIMIT;
      st.resetsAt = iso(nextDay(now));
    }
    throw err;
  }
  count(st, res.headers);
  const games: PropLineGame[] = [];
  const list = listSplitter();
  const text = new TextDecoder();
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      for (const raw of list.push(text.decode(chunk, { stream: true }))) {
        const game = propLineGame(raw, l, now, part.appsOnly);
        if (game) games.push(game);
      }
    }
  } catch (err) {
    throw lost("propline", err, timeout);
  }
  if (!list.whole()) throw new SourceError({ code: "cut_short", message: `${SOURCE_LABEL.propline}: the answer broke off` }, 0, null);
  return games;
}

/** Its own count of the day's requests, which comes with every answer. */
function count(st: State, h: Headers) {
  const n = (name: string) => (h.has(name) && Number.isFinite(Number(h.get(name))) ? Number(h.get(name)) : null);
  const resets = n("x-daily-reset");
  const at = resets ? iso(resets * 1000) : st.resetsAt;
  const used = n("x-daily-used");
  // Leagues are read side by side, and their answers may come back in another order.
  if (used != null) st.used = at === st.resetsAt ? Math.max(used, st.used ?? 0) : used;
  st.limit = n("x-daily-limit") ?? st.limit;
  st.resetsAt = at;
}

async function save(read: { league: string; games: PropLineGame[] }[], at: string) {
  const fresh = new Set(read.map((r) => r.league));
  const feeds = read.map(({ league, games }): ExtraFeed => ({
    source: "propline",
    league,
    fetchedAt: at,
    props: games.flatMap((g) => g.props),
    games: games.map((g) => ({ id: g.id, startsAt: g.startsAt, readAt: at })),
  }));
  const boards = read.flatMap(({ league, games }) => {
    const board = boardOf(games);
    return board ? [[league, board] as const] : [];
  });
  await Promise.all([
    writeJson(FEEDS, [...(await propLineFeeds()).filter((f) => !fresh.has(f.league)), ...feeds]),
    writeJson(BOARD, { ...(await readBig<FullBoard>(BOARD)), ...Object.fromEntries(boards) }),
    saveApps(Object.fromEntries(read.map(({ league, games }) => [league, { at, lines: games.flatMap((g) => g.apps) }]))),
  ]);
}

export const propLineFeeds = async (): Promise<ExtraFeed[]> => (await readBig<ExtraFeed[]>(FEEDS)) ?? [];
/** PrizePicks' board as PropLine last had it, by league. */
export const propLineBoard = async (): Promise<FullBoard> => (await readBig<FullBoard>(BOARD)) ?? {};

/** The other apps' lines, as last read. */
export type SavedApps = Record<string, { at: string; lines: AppLine[] }>;
export const propLineApps = async (): Promise<SavedApps> => (await readBig<SavedApps>(APPS)) ?? {};

/** How it stands, for the Settings page. */
export async function propLineHealth(starts: Starts, now = Date.now()): Promise<ExtraSourceHealth> {
  const st = await readState();
  // What the spare has filled in since is its own.
  const feeds = (await propLineFeeds()).map((f) => ({ ...f, props: f.props.filter((p) => !p.source) })).filter((f) => f.props.length);
  const configured = keyOf() != null;
  const next = configured ? nextRead(planOf(st, starts, now)) : null;
  const wait = Math.max(ms(st.retryAfter) ?? 0, st.error ? (ms(st.lastAttemptAt) ?? 0) + RETRY_MS : 0);
  return {
    source: "propline",
    label: SOURCE_LABEL.propline,
    configured,
    fetchedAt: feeds.map((f) => f.fetchedAt).sort().pop() ?? null,
    leagues: feeds.map((f) => ({ league: f.league, fetchedAt: f.fetchedAt, oldestAt: f.fetchedAt, props: f.props.length })).sort((a, b) => a.league.localeCompare(b.league)),
    books: [...new Set(feeds.flatMap((f) => f.props.flatMap((p) => p.prices.map((x) => x.book))))].sort(),
    used: configured ? (st.limit ?? DAY_LIMIT) - leftToday(st, now) : null,
    limit: st.limit ?? (configured ? DAY_LIMIT : null),
    unit: "requests",
    resetsAt: iso((ms(st.resetsAt) ?? 0) > now ? ms(st.resetsAt)! : nextDay(now)),
    nextAt: next == null ? null : iso(Math.max(next, wait)),
    error: st.error,
  };
}

/** The same for the spare: the games it filled in are saved with PropLine's own. */
export async function spareHealth(starts: Starts, now = Date.now()): Promise<ExtraSourceHealth> {
  const st = await readState();
  const leagues = (await propLineFeeds()).flatMap((f) => {
    const own = f.props.filter((p) => p.source === "parlay");
    const reads = own.flatMap((p) => p.fetchedAt ?? []).sort();
    return reads.length ? [{ league: f.league, fetchedAt: reads.at(-1)!, oldestAt: reads[0]!, props: own.length }] : [];
  });
  return parlayHealth(keyOf() ? await gapsIn(st, starts, now) : [], leagues, now);
}
