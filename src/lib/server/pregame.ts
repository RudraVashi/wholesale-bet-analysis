import "server-only";
import { APP_IDS, appsNow } from "@/lib/apps";
import { readyToGrade } from "@/lib/grade";
import { countedOf, type PickCandidate } from "@/lib/pick";
import { isGood, marginFor, tonightCall, worthAt } from "@/lib/plain";
import { mayNotPlay } from "@/lib/availability";
import { carriesPair } from "@/lib/discount";
import { playerKey } from "@/lib/extra-books";
import { onePerPlayer } from "@/lib/good-picks";
import { closeAt } from "@/lib/learn";
import {
  bestPage,
  BUY_GAP_MS,
  byRules,
  canReread,
  gameStarts,
  HOLD_MS,
  IDLE_EVERY_MS,
  LOOK_EVERY_MS,
  LOST_MS,
  MAX_CREDITS,
  NIGHTS,
  pagesLeft,
  pregameRecord,
  recordOf,
  RULES,
  shareBegun,
  statScores,
  whenToLook,
  type Allowance,
  type Night,
  type NightPage,
  type PregameStatus,
} from "@/lib/pregame";
import { entryKey } from "@/lib/pricing/pickem";
import { settledBy } from "@/lib/readings";
import { rereadPlan } from "@/lib/reread";
import { extraKey } from "@/lib/extra-books";
import { boardForPage, boardReadings, oldestOf, type FullBoard } from "@/lib/full-board";
import { logFinding, silentLeagues, STOPPED_MS } from "@/lib/night-check";
import { ALERT_HOURS, hourIn } from "@/lib/alerts";
import { alarmWaits, alertStatus, sendAlarm, sendAlerts, sendCheck, sendResults } from "@/lib/server/alerts";
import { readJson, withLock, writeJson } from "@/lib/server/cache";
import { getCheatSheets } from "@/lib/server/cheat-sheet";
import {
  boardAllowance,
  extraBooksConfigured,
  extraBooksDue,
  extraIndex,
  finishedProps,
  fullBoardDue,
  pricedStarts,
  readFullBoard,
  refreshExtraBooks,
  refreshFullBoard,
  refreshTennis,
  tennisDue,
  wantedLeagues,
  type Wanted,
} from "@/lib/server/extra-books";
import { gradePicks } from "@/lib/server/grade";
import { judgeFresh, type Judgement } from "@/lib/server/judge";
import { learnFromFinished, priceOptions } from "@/lib/server/learn";
import { buyPage } from "@/lib/server/pages";
import { logTrouble, pruneLog } from "@/lib/server/price-log";
import { apiConfigured, PrizePicksApiError, readUsage } from "@/lib/server/prizepicks-api";
import { lastPrices, propLineEvery, propLineReads, type PropLineAsk } from "@/lib/server/propline";
import { noteReadings, readAgain } from "@/lib/server/readings";
import { getCoverage } from "@/lib/server/reference";
import { savedRows } from "@/lib/server/saved-board";
import { goOver, lastChecked, readScored } from "@/lib/server/scorebook";
import { syncedPicks } from "@/lib/server/shown";
import { syncedSettings } from "@/lib/server/sync-store";
import { against, playedBy } from "@/lib/shown";
import { canonStatKey } from "@/lib/research";
import { TENNIS } from "@/lib/tennis";
import { gameDay } from "@/lib/track";
import type { ApiUsage, StatPage } from "@/lib/types";

/**
 * The check before games, with no page open (see lib/pregame for when it looks and what it buys).
 * Each look reads the free list and PropLine, or without that PrizePicks' whole board when a game is close and
 * the sportsbooks when their last prices are running out, buys a page when one is worth its credit, judges every saved
 * line the way the pages do (with a game's prices read again where they're too old for it), reads an
 * entry's numbers again before it counts, and notes the good picks so their results can be checked the
 * next day. Two desks sharing a folder (DESK_SHARED_DIR) take turns: whichever gets there first looks, and
 * both show what it found.
 */

const MIN = 60_000;
const SETTING = "pregame-setting";
const LOCK = "pregame-run";
/** A look is a few reads, some waiting a minute for their turn: a lock older than this is a crashed run's. */
const STALE_MS = 10 * MIN;
/** A page is bought only once the whole board has been read this recently: it's for what the board leaves out. */
const BOARD_FIRST_MS = 60 * MIN;
const KEEP_NIGHTS = 60;
/** More than any night has had: stopping short would leave out the late ones, and the record with them. */
const KEEP_PICKS = 200;
/** For each of the other apps, one a player. */
const KEEP_APP_PICKS = 100;
const SCORE_BACK_MS = 7 * 86_400_000;
/** How often to see whether an entry you played has finished. */
const RESULTS_EVERY_MS = 5 * MIN;

const switchedOff = () => process.env.DESK_PREGAME === "off";
const iso = (t: number) => new Date(t).toISOString();

const readNights = async (): Promise<Night[]> => (await readJson<Night[]>(NIGHTS)) ?? [];

/** Credits a day it may use: set on the Settings page, for every desk sharing the folder. */
async function readCap(): Promise<number> {
  const cap = (await readJson<{ cap?: number }>(SETTING))?.cap;
  return typeof cap === "number" ? Math.min(MAX_CREDITS, Math.max(0, Math.round(cap))) : MAX_CREDITS;
}

export async function setPregameCap(cap: number): Promise<void> {
  await writeJson(SETTING, { cap: Math.min(MAX_CREDITS, Math.max(0, Math.round(cap))) });
}

/** Today's night, started when there isn't one yet. */
function tonight(nights: Night[], now: number): Night {
  const day = gameDay(iso(now));
  const last = nights.at(-1);
  if (last?.day === day) {
    // Begun before the rules last changed, with nothing found by the old ones: it's the new ones' night.
    if (last.rules !== RULES && !last.picks.length && !last.entry) last.rules = RULES;
    return last;
  }
  const night: Night = { day, rules: RULES, looks: 0, lookedAt: iso(0), checked: 0, spent: 0, pages: [], picks: [], entry: null };
  nights.push(night);
  return night;
}

const save = (nights: Night[]) => writeJson(NIGHTS, nights.slice(-KEEP_NIGHTS));

// ---------------------------------------------------------------------------
// PrizePicks' whole board, which costs no credits

/** The board covers the US leagues. Tennis lines come from their own read (see refreshTennis), so tennis starts don't call for it. */
const covered = (league: string) => league.toUpperCase() !== TENNIS;

/** Lays what the board shows over the lines bought before. */
async function layBoard(): Promise<void> {
  const now = Date.now();
  await noteReadings(boardReadings(await savedRows(), await readFullBoard(now), now), now);
}

/** Reads the board: these leagues' at least. */
export async function readBoard(leagues?: Iterable<string>): Promise<boolean> {
  const read = await refreshFullBoard(leagues);
  if (read) await layBoard();
  return read;
}

/** Reads the prices that are due. PropLine's bring PrizePicks' board along. */
export async function readPrices(wanted: Wanted, ask?: PropLineAsk): Promise<void> {
  if (await refreshExtraBooks(wanted, ask)) await layBoard();
}

/** Whether someone opening a page now should get a newer board. `starts`: the games the desk can judge. */
export async function pageWantsBoard(lines: { league: string; startsAt: string | null }[], now = Date.now()): Promise<boolean> {
  if (!extraBooksConfigured()) return false;
  const { left, last, live } = await boardAllowance(now);
  return !live && boardForPage({ starts: gameStarts(lines.filter((l) => covered(l.league))), last, left, now });
}

/** Whether the board can say if PrizePicks still has this pick's number: OddsPapi's leaves out whole ones, and the one that's `live` only has some leagues. */
const onBoard = (c: PickCandidate, live?: ReadonlySet<string>) => (live ? live.has(c.league.toUpperCase()) : covered(c.league) && !Number.isInteger(c.line));

/** Whether an entry's numbers can still be checked before it's shown: by the board, or with a credit. */
const canCheck = async (a: Allowance): Promise<boolean> => canReread(a) || (await boardAllowance(a.now)).left > 0;

// ---------------------------------------------------------------------------
// Spending credits

/** The saved count of what's left this month, unknown when it's from last month. */
async function savedCredits(now: number): Promise<ApiUsage> {
  const u = await readUsage();
  return Date.parse(u.resetAt ?? "") <= now ? { ...u, creditsRemaining: null } : u;
}

/** What's left this month, asking for the count (free) when the saved one won't do. */
async function creditsLeft(now: number): Promise<ApiUsage> {
  const saved = await savedCredits(now);
  if (saved.creditsRemaining != null) return saved;
  await getCoverage();
  return savedCredits(now);
}

async function allowance(night: Pick<Night, "spent">, now: number, usage: ApiUsage): Promise<Allowance> {
  const [cap, settings] = await Promise.all([readCap(), syncedSettings()]);
  return {
    now,
    cap: apiConfigured() ? cap : 0,
    spent: night.spent,
    remaining: usage.creditsRemaining,
    reserve: settings.creditReserve,
    resetsAt: usage.resetAt ? Date.parse(usage.resetAt) : null,
  };
}

/**
 * Makes a request that costs a credit. It's counted before it's asked for, so a crash or a lost answer
 * can't lead to one too many, and taken back when it turns out free. Null when it fails.
 */
async function spend<T>(nights: Night[], night: Night, ask: () => Promise<T>): Promise<T | null> {
  const before = (await readUsage()).creditsRemaining;
  night.spent += 1;
  await save(nights);
  try {
    const got = await ask();
    const after = (await readUsage()).creditsRemaining;
    // An unchanged count means it came free.
    if (after != null && after === before) night.spent -= 1;
    return got;
  } catch (err) {
    // PrizePicks doesn't charge for an answer that's an error. With no answer at all there's no telling.
    if (err instanceof PrizePicksApiError && err.status > 0) night.spent -= 1;
    return null;
  }
}

/**
 * Buys the page most likely to hold good picks, when the day's allowance and the prices say one is worth
 * it. `done`: none will be bought with what's left of today's games.
 */
async function maybeBuy(nights: Night[], now: number): Promise<{ bought: { page: StatPage; note: NightPage } | null; done: boolean }> {
  // PropLine's board has everything a page would show, and so does its spare's.
  if ((await boardAllowance(now)).live) return { bought: null, done: false };
  const night = tonight(nights, now);
  const [a, index, starts, opts, board] = await Promise.all([allowance(night, now, await creditsLeft(now)), extraIndex(now), pricedStarts(now), priceOptions(), readFullBoard(now)]);
  const begun = shareBegun(starts, now);
  // Close to the last games there's no time left to come back to an entry: the credit held for that buys a page too.
  const hold = !night.rereads?.length && starts.some((t) => t > now + HOLD_MS);
  if (pagesLeft({ ...a, begun, hold }) < 1) return { bought: null, done: begun >= 1 };
  const last = night.pages.at(-1);
  if (last && now - Date.parse(last.at) < BUY_GAP_MS) return { bought: null, done: false };
  const read = Object.entries(board).some(([league, b]) => covered(league) && now - Date.parse(b.at) < BOARD_FIRST_MS);
  if (!read && (await boardAllowance(now)).left > 0) return { bought: null, done: false };
  const seen = new Set(Object.values(board).flatMap((b) => b.offers.map((o) => extraKey(o.league, o.player, o.stat))));
  const plan = bestPage({ index, now, opts, bought: nights.slice(-2).flatMap((n) => n.pages), scores: statScores(nights), seen });
  if (!plan) return { bought: null, done: begun >= 1 };

  const page = await spend(nights, night, () => buyPage(plan));
  const { league, stat, from, to, expected } = plan;
  const note: NightPage | null = page && { league, stat, from, to, at: page.fetchedAt, lines: page.rows.length, expected, found: 0 };
  if (note) night.pages.push(note);
  await save(nights);
  return { bought: page && note && { page, note }, done: false };
}

/** Tries a look may take at an entry's numbers: each pick found off the board leaves another entry to ask about, at no cost. */
const TRIES = 3;

/**
 * Reads PrizePicks' numbers again when an entry hangs on older ones, and judges everything anew: from the
 * whole board when that can tell, or for a credit. `late`: there's no better use for the credit, so a long
 * shot will do (see lib/reread).
 */
async function settle(nights: Night[], was: Judgement, late: boolean): Promise<Judgement> {
  let seen = was;
  for (let i = 0; i < TRIES; i += 1) {
    const now = Date.now();
    const night = tonight(nights, now);
    const plan = rereadPlan(seen.candidates, { ...seen.opts, now, sure: night.sure ?? [], late });
    if (plan.length === 0) return seen;
    const note = (stood: (c: PickCandidate) => boolean) => {
      night.rereads = [
        ...(night.rereads ?? []),
        { at: iso(now), picks: plan.map((c) => ({ id: c.key, read: c.lineAsOf ?? null, was: c.was ?? null, chance: countedOf(c), stood: stood(c) })) },
      ];
      night.sure = [...new Set([...(night.sure ?? []), ...plan.filter(stood).map((c) => c.propKey)])];
    };
    const { left, live } = await boardAllowance(now);
    if (plan.every((c) => onBoard(c, live)) && left > 0 && (await readBoard(plan.map((c) => c.league)))) {
      seen = await judgeFresh(true);
      const up = new Set(seen.candidates.filter((c) => Date.parse(c.lineAsOf ?? "") >= now - MIN).map((c) => c.key));
      note((c) => up.has(c.key));
      await save(nights);
      continue;
    }
    // The next look has it, for nothing.
    if (live && plan.some((c) => onBoard(c, live))) return seen;
    if (!canReread(await allowance(night, now, await creditsLeft(now)))) return seen;
    const got = await spend(nights, night, () => readAgain(plan));
    night.unread = got ? undefined : true;
    if (got?.read) {
      note((c) => {
        const r = got.readings[c.rowId!];
        return r != null && !r.gone && r.line === c.line && (c.side === "over" ? r.more : r.less);
      });
    }
    await save(nights);
    if (!got) return seen;
    await noteReadings(got.readings, now);
    seen = await judgeFresh(true);
    if (got.read) return seen;
  }
  return seen;
}

// ---------------------------------------------------------------------------
// Looking

/** Looks this much early rather than a round late. */
const SLACK_MS = 20_000;

/** How often to look now, ms: after each read of PropLine, or without it every 10 minutes in the last hour and a half. Null when no game is near enough. */
async function lookEvery(games: Wanted, starts: number[], now: number): Promise<number | null> {
  const every = Math.min((await propLineEvery(games, now)) ?? Infinity, whenToLook(starts, now).active ? LOOK_EVERY_MS : Infinity);
  return Number.isFinite(every) ? every : null;
}

async function look(every: number): Promise<void> {
  const nights = await readNights();
  const night = tonight(nights, Date.now());
  // Another desk may have looked while this one waited.
  if (Date.now() - Date.parse(night.lookedAt) < every - SLACK_MS) return;

  const listed = (await getCheatSheets()).sheets.flatMap((s) => s.rows);
  const wanted = wantedLeagues(listed);
  games = wanted;
  starts = gameStarts(listed);
  // PrizePicks' numbers first: only prices read after a number went up say how good it is.
  const read = async () => {
    const board = await fullBoardDue(await pricedStarts());
    if (board) await readBoard();
    if (await extraBooksDue(wanted)) await readPrices(wanted);
    return board;
  };
  // The day's first prices are what say which games there are, and so whether the board is due.
  if (!(await read())) await read();
  if (await tennisDue(listed)) await refreshTennis(listed);

  night.unread = undefined;
  let found = await settle(nights, await judgeFresh(true), false);
  const { bought, done } = await maybeBuy(nights, Date.now());
  if (bought) {
    found = await judgeFresh(true);
    const ids = new Set(bought.page.rows.map((r) => r.id));
    bought.note.found = found.judged.filter((j) => isGood(j.verdict) && j.c.rowId != null && ids.has(j.c.rowId)).length;
    found = await settle(nights, found, false);
  }
  if (done) found = await settle(nights, found, true);

  const now = Date.now();
  const { candidates, opts, judged } = found;
  // As the pages see it: what can't be checked anymore counts as it was last seen.
  const settled = settledBy(night.sure ?? [], now, !night.unread && (await canCheck(await allowance(night, now, await savedCredits(now)))));
  const call = tonightCall(candidates, { ...opts, now, settled });
  const seen = new Set(night.picks.map((p) => p.id));
  const note = (c: PickCandidate) => {
    if (seen.has(c.key)) return;
    seen.add(c.key);
    const { league, player, team, opponent, stat, line, side, startsAt } = c;
    night.picks.push({ id: c.key, league, player, team, opponent, stat, line, side, startsAt, chance: countedOf(c), at: iso(now) });
  };
  // As the Good picks page shows them: one a player, and the one noted before for as long as it's good.
  const inEntry = new Set(call.entry?.legs.map((l) => l.c.key));
  const good = judged.filter((j) => isGood(j.verdict) && settled(j.c));
  for (const { lead } of onePerPlayer(good, (j) => 2 * Number(inEntry.has(j.c.key)) + Number(seen.has(j.c.key)))) if (night.picks.length < KEEP_PICKS) note(lead.c);
  // One that leans on a number seen a while ago doesn't count: PrizePicks may have another by now.
  if (call.entry?.result && !call.recheck && !call.old) {
    const { entry, legs, result } = call.entry;
    night.sure = [...new Set([...(night.sure ?? []), ...legs.map((l) => l.c.propKey)])];
    if (!night.entry) {
      // Strong picks can carry one that's just short of good by itself: noted too, so the entry can be scored.
      for (const l of legs) note(l.c);
      night.entry = { at: iso(now), entry: entryKey(entry), picks: legs.map((l) => l.c.key), pAll: result.pAll, needs: worthAt(result.pAll, marginFor(entry.picks, opts.minEv)) };
    }
  }
  // A discount's own number is on no other list, so it's scored by itself: is it worth what the desk said?
  for (const { d, p, call: said, known } of found.discounts) {
    const id = `discount|${d.id}|${d.line}`;
    if (p == null || !carriesPair(said) || (known && mayNotPlay(known)) || night.discounts?.some((x) => x.id === id)) continue;
    const { league, player, team, opponent, stat, line, startsAt } = d;
    (night.discounts ??= []).push({ id, league, player, team, opponent, stat, line, side: "over", startsAt, chance: p, at: iso(now) });
  }
  // The other apps' picks too, for today's games: their numbers are their own.
  const today = found.apps.filter((p) => gameDay(p.startsAt) === night.day);
  for (const { entry, good } of appsNow({ picks: today, read: [] }, { chosen: APP_IDS, minEv: opts.minEv, know: () => ({ injury: null, goalie: null }), now })) {
    for (const p of [...(entry?.picks ?? []), ...good]) {
      const mine = (night.apps ??= []);
      if (mine.filter((x) => x.app === p.app).length >= KEEP_APP_PICKS || mine.some((x) => x.app === p.app && x.league === p.league && playerKey(x.player) === playerKey(p.player))) continue;
      const { app, league, player, team, opponent, stat, line, side, startsAt, chance } = p;
      mine.push({ app, id: p.key, league, player, team, opponent, stat, line, side, startsAt, chance, at: iso(now) });
    }
  }
  night.looks += 1;
  night.lookedAt = iso(now);
  night.checked = Math.max(night.checked, call.judged);
  await save(nights);
  // Nobody you've played already, and nothing on the other side of a pick of yours: `candidates` are kept on your side.
  const yours = await syncedPicks();
  const played = playedBy(yours);
  await sendAlerts({
    candidates: candidates.filter((c) => !played(c)),
    judged: judged.filter((j) => !played(j.c)),
    discounts: found.discounts.map((f) => f.d).filter((d) => !played(d) && !against({ ...d, side: "over" }, yours)),
    apps: found.apps.filter((p) => !played(p) && !against(p, yours)),
    opts,
    settled,
    now,
  });
}

/** Notes where the sportsbooks closed on the last week's picks, from the finished games the nightly lesson read. */
async function noteCloses(nights: Night[]): Promise<boolean> {
  const wanted = nights.flatMap((n) => n.picks.filter((p) => p.close === undefined && p.startsAt));
  const read = new Map<string, Awaited<ReturnType<typeof finishedProps>>>();
  const opts = wanted.length ? await priceOptions() : {};
  let noted = false;
  for (const p of wanted) {
    const key = `${p.league}|${gameDay(p.startsAt!)}`;
    if (!read.has(key)) read.set(key, await finishedProps(p.league, gameDay(p.startsAt!)));
    const props = read.get(key);
    if (!props) continue;
    const stat = canonStatKey(p.stat);
    const f = props.find((x) => x.stat === stat && playerKey(x.player) === playerKey(p.player));
    const close = f ? closeAt(f, p.line, opts) : null;
    p.close = close ? (p.side === "over" ? close.over : 1 - close.over) : null;
    noted = true;
  }
  return noted;
}

/** The finished games are read the morning after. By now they'd have been. */
const CLOSE_BY_MS = 36 * 60 * MIN;
/** What the finished games had no close on, the desk's own last prices before the start may have (see lib/scorebook): college football always. */
async function fillCloses(nights: Night[], now: number): Promise<boolean> {
  let filled = false;
  for (const n of nights) {
    const open = n.picks.filter((p) => p.close === null || (p.close === undefined && now - Date.parse(p.startsAt ?? "") > CLOSE_BY_MS));
    const day = open.length ? await readScored(n.day) : null;
    for (const p of open) {
      const same = day?.leagues[p.league]?.picks.rules?.find((x) => x.side === p.side && x.line === p.line && playerKey(x.player) === playerKey(p.player) && canonStatKey(x.stat) === canonStatKey(p.stat));
      if (same?.close == null) continue;
      p.close = same.close;
      filled = true;
    }
  }
  return filled;
}

/** Scores the last week's picks whose games are over, from ESPN's box scores (free), and notes where the sportsbooks closed on them. */
async function scoreNights(now: number): Promise<void> {
  const nights = await readNights();
  const since = gameDay(iso(now - SCORE_BACK_MS));
  const recent = nights.filter((n) => n.day >= since);
  const [noted, filled] = [await noteCloses(recent), await fillCloses(recent, now)];
  if (noted || filled) await save(nights);
  const waiting = recent.flatMap((n) => [...n.picks, ...(n.discounts ?? []), ...(n.apps ?? [])].filter((p) => !p.result && !p.skip && readyToGrade(p, now)).map((p) => ({ p, req: { ...p, id: `${n.day}|${p.id}` } })));
  if (waiting.length === 0) return;
  const got = new Map((await gradePicks(waiting.map((w) => w.req), now)).map((o) => [o.id, o]));
  for (const { p, req } of waiting) {
    const o = got.get(req.id);
    if (o?.result) Object.assign(p, { result: o.result, actual: o.actual });
    else if (o && !o.retry) p.skip = true;
  }
  await save(nights);
}

// ---------------------------------------------------------------------------
// The loop

/** The games to look at: each league's starts, and all of them. */
let games: Wanted = new Map();
let starts: number[] = [];
let listedAt = 0;
let resultsAt = 0;
let busy = false;
let lastError = "";

function failed(what: string, err: unknown): void {
  const said = `${what} failed, will try again: ${err instanceof Error ? err.message : "unknown error"}`;
  if (said !== lastError) console.error(said);
  lastError = said;
}

/** The entries you've played: how the finished ones did goes to your phone. */
async function tellResults(now: number): Promise<void> {
  if (now - resultsAt < RESULTS_EVERY_MS) return;
  resultsAt = now;
  try {
    // The other desk's turn: soon again.
    if ((await withLock(LOCK, STALE_MS, () => sendResults(now).then(() => true))) == null) resultsAt = 0;
  } catch (err) {
    failed("Looking up results", err);
  }
}

/** Since when the desk has been running without a break, and when it last was: a PC that slept has old prices, and nothing's wrong. */
let awake = 0;
let tickedAt = 0;
const SLEPT_MS = 3 * MIN;

/** Says so when prices stop coming with a game near, and when they're back. */
async function watchPrices(now: number): Promise<void> {
  const last = await lastPrices(now);
  if (!last) return;
  const silent = silentLeagues([...games].filter(([league]) => propLineReads(league)), last, awake, now);
  if (await alarmWaits(silent, last, now)) await withLock(LOCK, STALE_MS, () => sendAlarm(silent, last, now));
}

/** The day it was last said that prices can't be saved: when nothing can be, the list of what was sent doesn't know. */
let toldTrouble = "";

/** Starts going over last night, and says what was wrong with it. And at once when nothing's being kept to go over. */
async function checkNight(now: number): Promise<void> {
  const [trouble, today] = [logTrouble(), gameDay(iso(now))];
  if (trouble && now - Date.parse(trouble.at) >= STOPPED_MS && toldTrouble !== today && hourIn(now, ALERT_HOURS)) {
    toldTrouble = today;
    const done = await withLock(LOCK, STALE_MS, async () => (await sendCheck(`${today}|log`, [logFinding(trouble.at)], now), true));
    if (!done) toldTrouble = "";
  }
  await goOver(now);
  const night = await lastChecked(now);
  if (night) await withLock(LOCK, STALE_MS, () => sendCheck(night.day, night.findings, now));
}

async function tick(): Promise<void> {
  if (busy || switchedOff()) return;
  busy = true;
  try {
    const now = Date.now();
    if (now - tickedAt > SLEPT_MS) awake = now;
    await tellResults(now);
    if (!extraBooksConfigured()) return;
    await watchPrices(now);
    if (now - listedAt >= IDLE_EVERY_MS) {
      const listed = (await getCheatSheets()).sheets.flatMap((s) => s.rows);
      games = wantedLeagues(listed);
      starts = gameStarts(listed);
      // With nothing listed (no connection, or between seasons) it asks again sooner.
      listedAt = starts.length ? now : now - IDLE_EVERY_MS + LOOK_EVERY_MS;
      // Last night's games first: the picks' closing prices come out of the same read.
      await learnFromFinished(now);
      await pruneLog(now);
      await withLock(LOCK, STALE_MS, () => scoreNights(now));
      await checkNight(now);
    }
    const every = await lookEvery(games, starts, now);
    if (every == null) return;
    const last = (await readNights()).at(-1);
    if (last && now - Date.parse(last.lookedAt) < every - SLACK_MS) return;
    await withLock(LOCK, STALE_MS, () => look(every));
    lastError = "";
  } catch (err) {
    failed("Check before games", err);
  } finally {
    busy = false;
    tickedAt = Date.now();
  }
}

const loop = globalThis as { deskPregame?: { tick: () => Promise<void> } };

/**
 * Starts the loop: once per server, however often it's called. A later call hands it this copy of the
 * code, since the dev server loads a new one after each change.
 */
export function startPregame(): void {
  if (loop.deskPregame) {
    loop.deskPregame.tick = tick;
    return;
  }
  const mine = { tick };
  loop.deskPregame = mine;
  setTimeout(() => void mine.tick(), 10_000).unref();
  setInterval(() => void mine.tick(), MIN / 2).unref();
}

// ---------------------------------------------------------------------------
// What the pages show

/** PrizePicks' board as the pages put it: the leagues read within half an hour of the newest, as of the first of them. One whose next game is days off is read less. */
function boardSeen(board: FullBoard): PregameStatus["board"] {
  const reads = Object.entries(board).flatMap(([league, r]) => (covered(league) ? [r] : []));
  const newest = Math.max(...reads.map((r) => Date.parse(oldestOf(r))));
  const recent = reads.filter((r) => newest - Date.parse(oldestOf(r)) <= 30 * 60_000);
  return recent.length ? { at: recent.map(oldestOf).sort()[0]!, lines: recent.reduce((n, r) => n + r.offers.length, 0), whole: recent.every((r) => r.whole) } : null;
}

/** How the check stands, given when the games the desk has lines for start. Spends nothing. */
export async function pregameStatus(lines: { league: string; startsAt: string | null }[], now = Date.now()): Promise<PregameStatus> {
  const [nights, usage, board, alerts] = await Promise.all([readNights(), savedCredits(now), readFullBoard(now), alertStatus(now)]);
  const off = switchedOff() ? "switched_off" : extraBooksConfigured() ? null : "no_books";
  const ahead = gameStarts(lines);
  const w = whenToLook(ahead, now);
  const night = nights.at(-1);
  const today = night && night.day === gameDay(iso(now)) && night.looks > 0 ? night : null;
  const every = off ? null : await lookEvery(wantedLeagues(lines, now), ahead, now);
  const active = every != null;
  const next = active ? Math.max(now, Date.parse(today?.lookedAt ?? "") + every || now) : off ? null : w.opens;
  const credits = await allowance({ spent: today?.spent ?? 0 }, now, usage);
  const reread = today?.rereads?.at(-1);
  const before = nights.findLast((n) => n !== today && n.picks.length > 0);
  const going = active && now - Math.max(Date.parse(today?.lookedAt ?? "") || 0, w.opens ?? 0) < LOST_MS + every;
  return {
    off,
    cap: credits.cap,
    left: usage.creditsRemaining,
    active,
    every,
    opensAt: w.opens == null ? null : iso(w.opens),
    firstGame: w.first == null ? null : iso(w.first),
    nextLookAt: next == null ? null : iso(next),
    confirms: !going ? null : !today?.unread && (await canCheck(credits)) ? "any" : "listed",
    board: boardSeen(board),
    alerts: alerts.on,
    sent: alerts.sent.flatMap(({ at, play }) => (play ? [{ at, play }] : [])),
    today: today && {
      looks: today.looks,
      lookedAt: today.lookedAt,
      checked: today.checked,
      spent: today.spent,
      pages: today.pages,
      picks: today.picks,
      sure: today.sure ?? [],
      entry: today.entry && { at: today.entry.at, entry: today.entry.entry },
      reread: reread ? { at: reread.at, asked: reread.picks.length, stood: reread.picks.filter((p) => p.stood).length } : null,
    },
    before: before ? { day: before.day, picks: before.picks } : null,
    record: pregameRecord(byRules(nights).now),
    older: byRules(nights).before.length ? pregameRecord(byRules(nights).before) : null,
    discounts: recordOf(nights.flatMap((n) => n.discounts ?? [])),
    apps: Object.fromEntries(APP_IDS.flatMap((app) => [[app, recordOf(nights.flatMap((n) => (n.apps ?? []).filter((p) => p.app === app)))]] as const).filter(([, r]) => r != null)),
  };
}
