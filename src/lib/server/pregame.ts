import "server-only";
import { readyToGrade } from "@/lib/grade";
import { countedOf, type PickCandidate } from "@/lib/pick";
import { isGood, marginFor, tonightCall, worthAt } from "@/lib/plain";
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
  pagesLeft,
  pregameRecord,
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
import { boardForPage, boardReadings } from "@/lib/full-board";
import { readJson, withLock, writeJson } from "@/lib/server/cache";
import { getCheatSheets } from "@/lib/server/cheat-sheet";
import {
  boardAllowance,
  extraBooksConfigured,
  extraBooksDue,
  extraIndex,
  finishedProps,
  fullBoardDue,
  readFullBoard,
  refreshExtraBooks,
  refreshFullBoard,
  refreshTennis,
  tennisDue,
  wantedLeagues,
} from "@/lib/server/extra-books";
import { gradePicks } from "@/lib/server/grade";
import { judgeFresh, type Judgement } from "@/lib/server/judge";
import { learnFromFinished, priceOptions } from "@/lib/server/learn";
import { buyPage } from "@/lib/server/pages";
import { apiConfigured, PrizePicksApiError, readUsage } from "@/lib/server/prizepicks-api";
import { noteReadings, readAgain } from "@/lib/server/readings";
import { getCoverage } from "@/lib/server/reference";
import { savedRows } from "@/lib/server/saved-board";
import { syncedSettings } from "@/lib/server/sync-store";
import { canonStatKey } from "@/lib/research";
import { TENNIS } from "@/lib/tennis";
import { gameDay } from "@/lib/track";
import type { ApiUsage, StatPage } from "@/lib/types";

/**
 * The check before games, with no page open (see lib/pregame for when it looks and what it buys).
 * Each look reads the free list, reads PrizePicks' whole board when a game is close and the sportsbooks
 * when their last prices are running out, buys a page when one is worth its credit, judges every saved
 * line the way the pages do (with a game's prices read again where they're too old for it), reads an
 * entry's numbers again before it counts, and notes the good picks so their results can be checked the
 * next day. Two desks sharing a folder (DESK_SHARED_DIR) take turns: whichever gets there first looks, and
 * both show what it found.
 */

const MIN = 60_000;
const NIGHTS = "pregame";
const SETTING = "pregame-setting";
const LOCK = "pregame-run";
/** A look is a few reads, some waiting a minute for their turn: a lock older than this is a crashed run's. */
const STALE_MS = 10 * MIN;
/** A page is bought only once the whole board has been read this recently: it's for what the board leaves out. */
const BOARD_FIRST_MS = 60 * MIN;
const KEEP_NIGHTS = 60;
const KEEP_PICKS = 40;
const SCORE_BACK_MS = 7 * 86_400_000;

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
  if (last?.day === day) return last;
  const night: Night = { day, rules: RULES, looks: 0, lookedAt: iso(0), checked: 0, spent: 0, pages: [], picks: [], entry: null };
  nights.push(night);
  return night;
}

const save = (nights: Night[]) => writeJson(NIGHTS, nights.slice(-KEEP_NIGHTS));

// ---------------------------------------------------------------------------
// PrizePicks' whole board, which costs no credits

/** The board covers the US leagues. Tennis lines come from their own read (see refreshTennis), so tennis starts don't call for it. */
const covered = (league: string) => league.toUpperCase() !== TENNIS;

/** Starts of the games the board covers, from the sportsbooks' prices. */
const coveredStarts = (index: ReadonlyMap<string, { game?: string | null; startsAt: string | null }[]>): number[] => [
  ...new Map([...index].filter(([key]) => covered(key.split("|")[0]!)).flatMap(([, all]) => all.map((e) => [e.game ?? e.startsAt, Date.parse(e.startsAt ?? "")] as const))).values(),
];

/** Reads the board, and lays what it shows over the lines bought before. */
export async function readBoard(): Promise<boolean> {
  if (!(await refreshFullBoard())) return false;
  const now = Date.now();
  await noteReadings(boardReadings(await savedRows(), await readFullBoard(now), now), now);
  return true;
}

/** Whether someone opening a page now should get a newer board. `starts`: the games the desk can judge. */
export async function pageWantsBoard(lines: { league: string; startsAt: string | null }[], now = Date.now()): Promise<boolean> {
  if (!extraBooksConfigured()) return false;
  const { left, last } = await boardAllowance(now);
  return boardForPage({ starts: gameStarts(lines.filter((l) => covered(l.league))), last, left, now });
}

/** Whether the board can say if PrizePicks still has this pick's number: it leaves out whole ones. */
const onBoard = (c: PickCandidate) => covered(c.league) && !Number.isInteger(c.line);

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
  const night = tonight(nights, now);
  const [a, index, opts, board] = await Promise.all([allowance(night, now, await creditsLeft(now)), extraIndex(now), priceOptions(), readFullBoard(now)]);
  const starts = coveredStarts(index);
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
    if (plan.every(onBoard) && (await boardAllowance(now)).left > 0 && (await readBoard())) {
      seen = await judgeFresh();
      const up = new Set(seen.candidates.filter((c) => Date.parse(c.lineAsOf ?? "") >= now - MIN).map((c) => c.key));
      note((c) => up.has(c.key));
      await save(nights);
      continue;
    }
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
    seen = await judgeFresh();
    if (got.read) return seen;
  }
  return seen;
}

// ---------------------------------------------------------------------------
// Looking

async function look(): Promise<void> {
  const nights = await readNights();
  const night = tonight(nights, Date.now());
  // Another desk may have looked while this one waited.
  if (Date.now() - Date.parse(night.lookedAt) < LOOK_EVERY_MS - MIN) return;

  const listed = (await getCheatSheets()).sheets.flatMap((s) => s.rows);
  const wanted = wantedLeagues(listed);
  const boardIsDue = async () => fullBoardDue(coveredStarts(await extraIndex()).filter(Number.isFinite));
  // PrizePicks' numbers first: only prices read after a number went up say how good it is.
  const first = await boardIsDue();
  if (first) await readBoard();
  if (await extraBooksDue(wanted)) await refreshExtraBooks(wanted);
  if (await tennisDue(listed)) await refreshTennis(listed);
  // The day's first prices are what say which games there are.
  if (!first && (await boardIsDue())) await readBoard();

  night.unread = undefined;
  let found = await settle(nights, await judgeFresh(), false);
  const { bought, done } = await maybeBuy(nights, Date.now());
  if (bought) {
    found = await judgeFresh();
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
  night.looks += 1;
  night.lookedAt = iso(now);
  night.checked = Math.max(night.checked, call.judged);
  await save(nights);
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

/** Scores the last week's picks whose games are over, from ESPN's box scores (free), and notes where the sportsbooks closed on them. */
async function scoreNights(now: number): Promise<void> {
  const nights = await readNights();
  const since = gameDay(iso(now - SCORE_BACK_MS));
  const recent = nights.filter((n) => n.day >= since);
  if (await noteCloses(recent)) await save(nights);
  const waiting = recent.flatMap((n) => n.picks.filter((p) => !p.result && !p.skip && readyToGrade(p, now)).map((p) => ({ p, req: { ...p, id: `${n.day}|${p.id}` } })));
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

let starts: number[] = [];
let listedAt = 0;
let busy = false;
let lastError = "";

async function tick(): Promise<void> {
  if (busy || switchedOff() || !extraBooksConfigured()) return;
  busy = true;
  try {
    const now = Date.now();
    if (now - listedAt >= IDLE_EVERY_MS) {
      starts = gameStarts((await getCheatSheets()).sheets.flatMap((s) => s.rows));
      // With nothing listed (no connection, or between seasons) it asks again sooner.
      listedAt = starts.length ? now : now - IDLE_EVERY_MS + LOOK_EVERY_MS;
      // Last night's games first: the picks' closing prices come out of the same read.
      await learnFromFinished(now);
      await withLock(LOCK, STALE_MS, () => scoreNights(now));
    }
    if (!whenToLook(starts, now).active) return;
    const last = (await readNights()).at(-1);
    if (last && now - Date.parse(last.lookedAt) < LOOK_EVERY_MS) return;
    await withLock(LOCK, STALE_MS, look);
    lastError = "";
  } catch (err) {
    const said = err instanceof Error ? err.message : "unknown error";
    if (said !== lastError) console.error(`Check before games failed, will try again: ${said}`);
    lastError = said;
  } finally {
    busy = false;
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
  setInterval(() => void mine.tick(), MIN).unref();
}

// ---------------------------------------------------------------------------
// What the pages show

/** How the check stands, given when the games the desk has lines for start. Spends nothing. */
export async function pregameStatus(lines: { league: string; startsAt: string | null }[], now = Date.now()): Promise<PregameStatus> {
  const [nights, usage, board] = await Promise.all([readNights(), savedCredits(now), readFullBoard(now)]);
  const off = switchedOff() ? "switched_off" : extraBooksConfigured() ? null : "no_books";
  const w = whenToLook(gameStarts(lines), now);
  const night = nights.at(-1);
  const today = night && night.day === gameDay(iso(now)) && night.looks > 0 ? night : null;
  const active = !off && w.active;
  const next = active ? Math.max(now, Date.parse(today?.lookedAt ?? "") + LOOK_EVERY_MS || now) : off ? null : w.opens;
  const credits = await allowance({ spent: today?.spent ?? 0 }, now, usage);
  const reread = today?.rereads?.at(-1);
  const before = nights.findLast((n) => n !== today && n.picks.length > 0);
  const going = active && now - Math.max(Date.parse(today?.lookedAt ?? "") || 0, w.opens ?? 0) < LOST_MS;
  return {
    off,
    cap: credits.cap,
    left: usage.creditsRemaining,
    active,
    opensAt: w.opens == null ? null : iso(w.opens),
    firstGame: w.first == null ? null : iso(w.first),
    nextLookAt: next == null ? null : iso(next),
    confirms: !going ? null : !today?.unread && (await canCheck(credits)) ? "any" : "listed",
    board: Object.entries(board).reduce<PregameStatus["board"]>((b, [league, r]) => (covered(league) ? { at: r.at, lines: (b?.lines ?? 0) + r.offers.length } : b), null),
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
  };
}
