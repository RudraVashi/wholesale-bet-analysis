import "server-only";
import type { AppLine } from "@/lib/apps";
import { SOURCE_LABEL, type ExtraFeed } from "@/lib/extra-books";
import type { FullBoard, GameId } from "@/lib/full-board";
import { gamesIn } from "@/lib/game-reads";
import { inAnswer, PARLAY_LEAGUES } from "@/lib/parlay";
import { PICK_DEFAULTS } from "@/lib/pick";
import {
  boardOf,
  FAST_LEAD_MS,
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
  withNewerGames,
  withOwnReads,
  type PropLineGame,
  type PropLineLeague,
  type PropLinePart,
  type ReadPlan,
  type SavedLeague,
} from "@/lib/propline";
import { readBig, readJson, withLock, writeJson } from "@/lib/server/cache";
import { parlayDue, parlayHealth, parlayOn, readParlay, type Gap } from "@/lib/server/parlay";
import { keepApps, keepLines } from "@/lib/server/price-log";
import { askSource, lost, SourceError } from "@/lib/server/source-error";
import type { ApiErrorInfo, ExtraSourceHealth } from "@/lib/types";

/**
 * PropLine, read on the server: the sportsbooks' prices, PrizePicks' board and the other apps' lines, a
 * league to a request (see lib/propline for what's in one and how often it's asked for). While it answers
 * it's where the desk's prices come from, and the two monthly sources only do what it can't. When it
 * doesn't, for five minutes or because a day's requests are gone, ParlayAPI fills in a game at a time (see
 * lib/server/parlay): what it says of one is saved here, in place of what PropLine last had. The monthly
 * sources take over from both. Whatever is saved here also goes in the price log (see lib/price-log). The key stays on
 * the server and out of logs.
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
/** A lock older than this is a crashed run's: even when nothing comes through, a read is over sooner. */
const STALE_MS = 8 * MIN;
/**
 * A league that takes PropLine too long is asked for in two shares of the stats, or in four when those do too, for the
 * next two hours. On Dec 23, 2026, with 15 NBA games on, everything in one was 110 MB: mostly 13 to 15 seconds, but
 * from 12:10 to 12:13 PM it failed after 40, twice. Since that evening it runs no more than two requests this big at
 * once for a key, so a league's shares are read one after the other, and two leagues at a time.
 */
const MOST_SHARES = 4;
const SHARES_MS = 120 * MIN;
const LEAGUES_AT_ONCE = 2;
/**
 * One game isn't big, and comes through when a league doesn't: at 6:05 PM that day in 11 to 19 seconds, where a quarter
 * of the NBA got nowhere in 45. So then the next games to start are read by themselves, this many at most.
 */
const NEXT_GAMES = 8;
const GAMES_AT_ONCE = 4;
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
/** The other apps' lines by themselves: a page waits for them, so not for long. */
const LINES_TIMEOUT_S = 4;
/** A game by itself mostly takes two or three seconds. No more than this many for one look at a page. */
const GAME_TIMEOUT_S = 30;
const GAMES_A_LOOK = 3;
/** What's this new isn't read again for someone opening a page. */
const PAGE_LEAST_MS = 45_000;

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

/**
 * How often the soonest game's league is read now, ms. Null when no game is near enough, or the day's requests are gone.
 * While PropLine doesn't answer it's tried as often: it's mostly back within minutes, and the spare goes by the same looks.
 */
export async function propLineEvery(starts: Starts, now = Date.now()): Promise<number | null> {
  const st = await readState();
  return keyOf() && leftToday(st, now) > RESERVE ? (readEvery(planOf(st, starts, now))[0]?.every ?? null) : null;
}

let inflight: Promise<boolean> | null = null;

/**
 * Reads the leagues that are due, and from the spare what PropLine can't. True when anything was read. One read at a
 * time across requests and desks: a second call joins the first, and one that finds another desk reading does nothing.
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
  const leagues = toRead(st, starts, Date.now(), ask);
  if (leagues.length === 0) return filled;
  // For the same reason a league that failed last time has its next games read before it's tried again.
  const before = leagues.filter(({ league }) => st.failing[league]);
  let games = await readNext(before, key, st);
  const now = Date.now();
  const at = iso(now);
  st.lastAttemptAt = at;
  const answers = await fewAtOnce(leagues, LEAGUES_AT_ONCE, (l) => readLeague(l, key, st, now));
  const read = answers.flatMap((a, i) => (a.status === "fulfilled" ? [{ league: leagues[i]!.league, games: a.value }] : []));
  const failed = answers.flatMap((a) => (a.status === "rejected" ? [a.reason as unknown] : []));
  const why = failed.find((e): e is SourceError => e instanceof SourceError);
  if (failed.length && !why) throw failed[0];
  st.error = why?.info ?? null;
  st.retryAfter = why?.status === 429 ? iso(now + (why.retryAfterMs ?? RETRY_MS)) : null;
  const well = new Set<string>(read.map((r) => r.league));
  st.failing = Object.fromEntries([...Object.entries(st.failing), ...leagues.flatMap(({ league }) => (st.failing[league] ? [] : [[league, at] as const]))].filter(([league]) => !well.has(league)));
  if (read.length) {
    await save(read, at);
    for (const { league } of read) st.read[league] = at;
  }
  games = (await readNext(leagues.filter((l) => st.failing[l.league] && !before.includes(l)), key, st)) || games;
  st.failingSince = read.length || games ? null : (st.failingSince ?? at);
  await writeJson(STATE, st);
  return filled || read.length > 0 || games;
}

/** The next games of these leagues, each by itself (see NEXT_GAMES). True when any came through. */
async function readNext(leagues: PropLineLeague[], key: string, st: State): Promise<boolean> {
  if (leagues.length === 0) return false;
  const now = Date.now();
  const soon = (await propLineFeeds())
    .filter((f) => leagues.some((l) => l.league === f.league))
    .flatMap(gamesIn)
    .filter((g) => g.start > now && g.start - now <= FAST_LEAD_MS && now - g.read >= PAGE_LEAST_MS)
    .sort((a, b) => a.start - b.start || a.read - b.read);
  return readAlone(soon.slice(0, Math.max(0, Math.min(NEXT_GAMES, leftToday(st, now) - RESERVE))), key, st);
}

/** Reads what PropLine can't from the spare, and saves each game in place of what PropLine last had on it. */
async function fillIn(st: State, starts: Starts): Promise<boolean> {
  const now = Date.now();
  const gaps = await gapsIn(st, starts, now);
  const got = gaps.length ? await readParlay(gaps, now) : [];
  if (got.length === 0) return false;
  const at = iso(now);
  const by = Map.groupBy(got, (x) => x.g.league);
  for (const [league, own] of by) if (own.some(({ game }) => game.props.length)) st.spare = { ...st.spare, [league]: at };
  await inTurn(async () => {
    const apps = await propLineApps();
    const lines = [...by].map(([league, own]) => [
      league,
      { at, lines: [...(apps[league]?.lines ?? []).filter((a) => !own.some(({ g, game }) => inAnswer(a, g, game))), ...own.flatMap(({ game }) => game.apps)] },
    ]);
    const read = got.map(({ g, game }) => ({ league: g.league, id: g.mine, game: { ...game, source: "parlay" as const, props: game.props.map((p) => ({ ...p, source: "parlay" as const })) } }));
    await Promise.all([putGames(read, at), putApps(Object.fromEntries(lines) as SavedApps, true)]);
  });
  await writeJson(STATE, st);
  return true;
}

/** Reads for someone who has just opened a page, by what they're for: a second page joins the first one's. */
const forPage = new Map<string, Promise<boolean>>();
function onceFor(name: string, read: (key: string) => Promise<boolean>): Promise<boolean> {
  const key = keyOf();
  if (!key) return Promise.resolve(false);
  const going = forPage.get(name);
  if (going) return going;
  const mine = withLock(name, MIN, () => read(key))
    .then((done) => done === true)
    .catch(() => false)
    .finally(() => forPage.delete(name));
  forPage.set(name, mine);
  return mine;
}

/**
 * Reads these games by themselves, the first few, with everything on them: for someone who has just opened a page.
 * PrizePicks moves a good number within minutes, and what the last whole read saw is up to five minutes old. A request
 * a game, and two or three seconds. True when there's something new; when it fails, what was read before stands.
 */
export const refreshGames = (games: GameId[]): Promise<boolean> => (games.length ? onceFor(`${FEEDS}-again`, (key) => readGames(key, games)) : Promise.resolve(false));

async function readGames(key: string, games: GameId[]): Promise<boolean> {
  const now = Date.now();
  const [st, feeds] = [await readState(), await propLineFeeds()];
  if (!answering(st, now)) return false;
  const readAt = new Map(feeds.flatMap((f) => gamesIn(f).map((g) => [`${f.league}|${g.id}`, g.read] as const)));
  // Its count of the day's requests comes with the next whole read as well, so it isn't saved from here.
  return readAlone(games.filter((g) => now - (readAt.get(`${g.league}|${g.id}`) ?? 0) >= PAGE_LEAST_MS).slice(0, GAMES_A_LOOK), key, st);
}

/** Each of these games in a request of its own, with everything on it. Once one doesn't come through, no more are asked for. */
async function readAlone(games: GameId[], key: string, st: State): Promise<boolean> {
  const now = Date.now();
  let failed = false;
  const answers = await fewAtOnce(games, GAMES_AT_ONCE, async ({ league, id }) => {
    if (failed) return [];
    const [game] = await ask(PROPLINE_LEAGUES.find((l) => l.league === league)!, key, st, now, { game: id }).catch((err: unknown) => {
      failed = true;
      throw err;
    });
    // Without PrizePicks' numbers or anyone's prices it doesn't say what's become of them.
    return game?.boardAt && game.props.length ? [{ league, id, game }] : [];
  });
  const read = answers.flatMap((a) => (a.status === "fulfilled" ? a.value : []));
  if (read.length) await inTurn(() => putGames(read, iso(now)));
  return read.length > 0;
}

/** Runs these in order, so many at once, and says how each went. */
async function fewAtOnce<T, R>(items: readonly T[], atOnce: number, run: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = [];
  let next = 0;
  const line = async () => {
    for (let i = next++; i < items.length; i = next++) [out[i]] = (await Promise.allSettled([run(items[i]!)])) as [PromiseSettledResult<R>];
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, line));
  return out;
}

/** The same for only the other apps' lines, in these leagues: a request a league, and half a second. */
export function refreshAppLines(leagues: Iterable<string>): Promise<boolean> {
  const wanted = new Set(leagues);
  return onceFor(`${APPS}-read`, (key) => readLines(key, wanted));
}

async function readLines(key: string, wanted: ReadonlySet<string>): Promise<boolean> {
  const now = Date.now();
  const [st, saved] = [await readState(), await propLineApps()];
  if (!answering(st, now)) return false;
  const ahead = ({ startsAt }: AppLine) => Date.parse(startsAt) > now && Date.parse(startsAt) - now <= PICK_DEFAULTS.horizonHours * 3_600_000;
  const due = PROPLINE_LEAGUES.filter(({ league }) => wanted.has(league) && saved[league]?.lines.some(ahead) && now - (ms(saved[league].at) ?? 0) >= PAGE_LEAST_MS);
  const answers = await Promise.allSettled(due.map(async (l) => [l.league, await ask(l, key, st, now, { appsOnly: true })] as const));
  const read = answers.flatMap((a) => (a.status === "fulfilled" ? [a.value] : []));
  if (read.length) await inTurn(() => putApps(Object.fromEntries(read.map(([league, games]) => [league, { at: iso(now), lines: namedAs(games.flatMap((g) => g.apps), saved[league]!.lines) }]))));
  return read.length > 0;
}

/** Whole reads, a game's and the apps' lines can come in together, at either desk, and each is saved in with the rest: one after the other. */
async function inTurn(save: () => Promise<void>): Promise<void> {
  // Saving takes a moment, and after ten seconds a lock is a crashed run's.
  for (let i = 0; i < 300; i += 1) {
    if (await withLock(`${FEEDS}-save`, 10_000, async () => (await save(), true))) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("Couldn't save what PropLine said: another save never ended");
}

/** The apps' lines, a league at a time. A whole read that began before the last one of these doesn't put older lines back. In turn (see inTurn), like the next two. `spare`: some of them are the spare's. */
async function putApps(read: SavedApps, spare = false): Promise<void> {
  const had = await propLineApps();
  const fresh = Object.entries(read).filter(([league, { at }]) => !((had[league]?.at ?? "") > at));
  await writeJson(APPS, { ...had, ...Object.fromEntries(fresh) });
  for (const [league, lines] of fresh) keepApps(league, lines, spare);
}

/** Games read by themselves, each in place of what was known of it. */
async function putGames(read: { league: string; id: string; game: PropLineGame }[], at: string): Promise<void> {
  await putLeagues([...new Set(read.map((r) => r.league))], (league, had) => withOwnReads(had, league, read.filter((r) => r.league === league), at));
}

/** What becomes of these leagues' prices and boards. */
async function putLeagues(leagues: string[], next: (league: string, had: SavedLeague) => SavedLeague): Promise<void> {
  const [feeds, board] = await Promise.all([propLineFeeds(), propLineBoard()]);
  const now = leagues.map((league) => ({ league, ...next(league, { feed: feeds.find((f) => f.league === league), board: board[league] }) }));
  await Promise.all([
    writeJson(FEEDS, [...feeds.filter((f) => !leagues.includes(f.league)), ...now.flatMap((l) => l.feed ?? [])]),
    writeJson(BOARD, { ...board, ...Object.fromEntries(now.flatMap((l) => (l.board ? [[l.league, l.board]] : []))) }),
  ]);
  for (const l of now) keepLines(l.league, l);
}

/** It didn't get everything together in time, or not all of it across: less at once may make it. */
const tooMuch = (err: unknown) => err instanceof SourceError && (err.status === 504 || err.status === 524 || err.info.code === "timeout" || err.info.code === "cut_short");

/** One league's games, with everything on them. */
async function readLeague(l: PropLineLeague, key: string, st: State, now: number): Promise<PropLineGame[]> {
  const inShares = async (of: number) => {
    if (of === 1) return ask(l, key, st, now);
    const shares: PropLineGame[][] = [];
    for (let at = 0; at < of; at += 1) shares.push(await ask(l, key, st, now, { share: { at, of } }));
    return joinShares(shares);
  };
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
  const timeout = part.appsOnly ? LINES_TIMEOUT_S : part.game ? GAME_TIMEOUT_S : TIMEOUT_S;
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
  const take = (said: string) => {
    for (const raw of list.push(said)) {
      const game = propLineGame(raw, l, now, part.appsOnly);
      if (game) games.push(game);
    }
  };
  try {
    // One game comes without a list around it.
    if (part.game) take("[");
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) take(text.decode(chunk, { stream: true }));
    if (part.game) take("]");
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

/** Whole leagues, with everything on them. */
async function save(read: { league: string; games: PropLineGame[] }[], at: string) {
  const whole = new Map(
    read.map(({ league, games }) => {
      const feed: ExtraFeed = {
        source: "propline",
        league,
        fetchedAt: at,
        props: games.flatMap((g) => g.props),
        games: games.map((g) => ({ id: g.id, startsAt: g.startsAt, readAt: at })),
      };
      return [league, { feed, board: boardOf(games) ?? undefined }] as const;
    }),
  );
  await inTurn(async () => {
    await Promise.all([
      putLeagues([...whole.keys()], (league, had) => withNewerGames(whole.get(league)!, had)),
      putApps(Object.fromEntries(read.map(({ league, games }) => [league, { at, lines: games.flatMap((g) => g.apps) }]))),
    ]);
  });
}

export const propLineFeeds = async (): Promise<ExtraFeed[]> => (await readBig<ExtraFeed[]>(FEEDS)) ?? [];
/** PrizePicks' board as PropLine last had it, by league. */
export const propLineBoard = async (): Promise<FullBoard> => (await readBig<FullBoard>(BOARD)) ?? {};

/** The other apps' lines, as last read. */
export type SavedApps = Record<string, { at: string; lines: AppLine[] }>;
export const propLineApps = async (): Promise<SavedApps> => (await readBig<SavedApps>(APPS)) ?? {};

/** When each league last had new prices, ms: from a whole read, from one of a game that's still ahead, or from the spare. Null without a key. */
export async function lastPrices(now = Date.now()): Promise<Map<string, number> | null> {
  if (!keyOf()) return null;
  const [st, feeds] = await Promise.all([readState(), propLineFeeds()]);
  const games = (league: string) => (feeds.find((f) => f.league === league)?.games ?? []).flatMap((g) => (Date.parse(g.startsAt) > now ? (ms(g.readAt) ?? 0) : 0));
  return new Map(PROPLINE_LEAGUES.map(({ league }) => [league, Math.max(ms(st.read[league]) ?? 0, ms(st.spare[league]) ?? 0, ...games(league))] as const).filter(([, at]) => at > 0));
}

/** The leagues it reads. */
export const propLineReads = (league: string): boolean => PROPLINE_LEAGUES.some((l) => l.league === league);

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
