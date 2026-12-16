import "server-only";
import { availabilityFinder, withAvailability } from "@/lib/availability";
import { gatherLines } from "@/lib/gather";
import { readyToGrade } from "@/lib/grade";
import { countedOf, type PickCandidate } from "@/lib/pick";
import { barsFrom, isGood, judgeAll, tonightCall, worthAt } from "@/lib/plain";
import {
  bestPage,
  BUY_GAP_MS,
  gameStarts,
  IDLE_EVERY_MS,
  LOOK_EVERY_MS,
  MAX_PAGES,
  pagesLeft,
  pregameRecord,
  shareBegun,
  statScores,
  whenToLook,
  type Night,
  type NightPage,
  type PregameStatus,
} from "@/lib/pregame";
import { entryKey } from "@/lib/pricing/pickem";
import { readJson, withLock, writeJson } from "@/lib/server/cache";
import { getCheatSheets } from "@/lib/server/cheat-sheet";
import { getAvailability } from "@/lib/server/context";
import { extraBooksConfigured, extraBooksDue, extraIndex, refreshExtraBooks, wantedLeagues } from "@/lib/server/extra-books";
import { gradePicks } from "@/lib/server/grade";
import { priceOptions } from "@/lib/server/learn";
import { buyPage } from "@/lib/server/pages";
import { apiConfigured, PrizePicksApiError, readUsage } from "@/lib/server/prizepicks-api";
import { getCoverage, getPayouts } from "@/lib/server/reference";
import { savedBoard, savedLeagues, withBooks } from "@/lib/server/saved-board";
import { syncedSettings } from "@/lib/server/sync-store";
import { gameDay } from "@/lib/track";
import type { ApiUsage, StatPage } from "@/lib/types";

/**
 * The check before games, with no page open (see lib/pregame for when it looks and what it buys).
 * Each look reads the free list, reads the sportsbooks when their last prices are running out, buys a
 * page when one is worth its credit, judges every saved line the way the pages do, and notes the good
 * picks so their results can be checked the next day. Two desks sharing a folder (DESK_SHARED_DIR)
 * take turns: whichever gets there first looks, and both show what it found.
 */

const MIN = 60_000;
const NIGHTS = "pregame";
const SETTING = "pregame-setting";
const LOCK = "pregame-run";
/** A look is a few reads, some waiting a minute for their turn: a lock older than this is a crashed run's. */
const STALE_MS = 10 * MIN;
const KEEP_NIGHTS = 60;
const KEEP_PICKS = 40;
const SCORE_BACK_MS = 7 * 86_400_000;

const switchedOff = () => process.env.DESK_PREGAME === "off";
const iso = (t: number) => new Date(t).toISOString();

const readNights = async (): Promise<Night[]> => (await readJson<Night[]>(NIGHTS)) ?? [];

/** Credits a day it may use: set on the Settings page, for every desk sharing the folder. */
async function readCap(): Promise<number> {
  const cap = (await readJson<{ cap?: number }>(SETTING))?.cap;
  return typeof cap === "number" ? Math.min(MAX_PAGES, Math.max(0, Math.round(cap))) : MAX_PAGES;
}

export async function setPregameCap(cap: number): Promise<void> {
  await writeJson(SETTING, { cap: Math.min(MAX_PAGES, Math.max(0, Math.round(cap))) });
}

/** Today's night, started when there isn't one yet. */
function tonight(nights: Night[], now: number): Night {
  const day = gameDay(iso(now));
  const last = nights.at(-1);
  if (last?.day === day) return last;
  const night: Night = { day, looks: 0, lookedAt: iso(0), checked: 0, spent: 0, pages: [], picks: [], entry: null };
  nights.push(night);
  return night;
}

const save = (nights: Night[]) => writeJson(NIGHTS, nights.slice(-KEEP_NIGHTS));

// ---------------------------------------------------------------------------
// Buying a page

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

/** Buys the page most likely to hold good picks, when the day's allowance and the prices say one is worth it. */
async function maybeBuy(nights: Night[], now: number): Promise<{ page: StatPage; note: NightPage } | null> {
  const night = tonight(nights, now);
  const last = night.pages.at(-1);
  if (!apiConfigured() || (last && now - Date.parse(last.at) < BUY_GAP_MS)) return null;
  const [cap, settings, usage, index, opts] = await Promise.all([readCap(), syncedSettings(), creditsLeft(now), extraIndex(now), priceOptions()]);
  const games = new Map([...index.values()].flat().map((e) => [e.game ?? e.startsAt, Date.parse(e.startsAt ?? "")]));
  const left = pagesLeft({
    now,
    cap,
    spent: night.spent,
    remaining: usage.creditsRemaining,
    reserve: settings.creditReserve,
    resetsAt: usage.resetAt ? Date.parse(usage.resetAt) : null,
    begun: shareBegun(games.values(), now),
  });
  if (left < 1) return null;
  const plan = bestPage({ index, now, opts, bought: nights.slice(-2).flatMap((n) => n.pages), scores: statScores(nights) });
  if (!plan) return null;

  // Counted before it's asked for, so a crash or a lost answer can't lead to one page too many.
  night.spent += 1;
  await save(nights);
  try {
    const page = await buyPage(plan);
    const after = (await readUsage()).creditsRemaining;
    // An unchanged count means it came free.
    if (after != null && after === usage.creditsRemaining) night.spent -= 1;
    const { league, stat, from, to, expected } = plan;
    const note: NightPage = { league, stat, from, to, at: page.fetchedAt, lines: page.rows.length, expected, found: 0 };
    night.pages.push(note);
    await save(nights);
    return { page, note };
  } catch (err) {
    // PrizePicks doesn't charge for an answer that's an error. With no answer at all there's no telling.
    if (err instanceof PrizePicksApiError && err.status > 0) night.spent -= 1;
    await save(nights);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Looking

/** Every line the desk has saved, judged as the pages judge it. */
async function judgeSaved(now: number) {
  const [cheat, leagues, settings, payouts, health] = await Promise.all([getCheatSheets(), savedLeagues(), syncedSettings(), getPayouts(), getAvailability(false)]);
  const boards = await Promise.all(leagues.map(async (l) => withBooks(await savedBoard(l.league))));
  const gathered = gatherLines({ sheets: cheat.sheets, boards, settings, payouts, now });
  const candidates = withAvailability(gathered.candidates, availabilityFinder(health.reports));
  const { minEdge, minEv } = settings;
  return {
    call: tonightCall(candidates, { now, payouts, minEdge, minEv }),
    good: judgeAll(candidates, barsFrom(payouts, minEdge, minEv), now).filter((j) => isGood(j.verdict)),
    minEv,
  };
}

async function look(): Promise<void> {
  const nights = await readNights();
  const night = tonight(nights, Date.now());
  // Another desk may have looked while this one waited.
  if (Date.now() - Date.parse(night.lookedAt) < LOOK_EVERY_MS - MIN) return;

  const wanted = wantedLeagues((await getCheatSheets()).sheets.flatMap((s) => s.rows));
  if (await extraBooksDue(wanted)) await refreshExtraBooks(wanted);
  const bought = await maybeBuy(nights, Date.now());

  const now = Date.now();
  const { call, good, minEv } = await judgeSaved(now);
  if (bought) {
    const ids = new Set(bought.page.rows.map((r) => r.id));
    bought.note.found = good.filter((j) => j.c.rowId != null && ids.has(j.c.rowId)).length;
  }
  const seen = new Set(night.picks.map((p) => p.id));
  const note = (c: PickCandidate) => {
    if (seen.has(c.key)) return;
    seen.add(c.key);
    const { league, player, team, opponent, stat, line, side, startsAt } = c;
    night.picks.push({ id: c.key, league, player, team, opponent, stat, line, side, startsAt, chance: countedOf(c), at: iso(now) });
  };
  for (const { c } of good) if (night.picks.length < KEEP_PICKS) note(c);
  if (!night.entry && call.entry?.result) {
    const { entry, legs, result } = call.entry;
    // Strong picks can carry one that's just short of good by itself: noted too, so the entry can be scored.
    for (const l of legs) note(l.c);
    night.entry = { at: iso(now), entry: entryKey(entry), picks: legs.map((l) => l.c.key), pAll: result.pAll, needs: worthAt(result.pAll, minEv) };
  }
  night.looks += 1;
  night.lookedAt = iso(now);
  night.checked = Math.max(night.checked, call.judged);
  await save(nights);
}

/** Scores the last week's picks whose games are over, from ESPN's box scores (free). */
async function scoreNights(now: number): Promise<void> {
  const nights = await readNights();
  const since = gameDay(iso(now - SCORE_BACK_MS));
  const recent = nights.filter((n) => n.day >= since);
  const waiting = recent.flatMap((n) => n.picks.filter((p) => !p.result && !p.skip && readyToGrade(p, now)).map((p) => ({ p, req: { ...p, id: `${n.day}|${p.id}` } })));
  if (waiting.length === 0) return;
  const got = new Map((await gradePicks(waiting.map((w) => w.req), now)).map((o) => [o.id, o]));
  for (const { p, req } of waiting) {
    const o = got.get(req.id);
    if (o?.result) p.result = o.result;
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
  const [cap, nights, usage] = await Promise.all([readCap(), readNights(), savedCredits(now)]);
  const off = switchedOff() ? "switched_off" : extraBooksConfigured() ? null : "no_books";
  const w = whenToLook(gameStarts(lines), now);
  const night = nights.at(-1);
  const today = night && night.day === gameDay(iso(now)) && night.looks > 0 ? night : null;
  const active = !off && w.active;
  const next = active ? Math.max(now, Date.parse(today?.lookedAt ?? "") + LOOK_EVERY_MS || now) : off ? null : w.opens;
  return {
    off,
    cap: apiConfigured() ? cap : 0,
    left: usage.creditsRemaining,
    active,
    opensAt: w.opens == null ? null : iso(w.opens),
    firstGame: w.first == null ? null : iso(w.first),
    nextLookAt: next == null ? null : iso(next),
    today: today && {
      looks: today.looks,
      lookedAt: today.lookedAt,
      checked: today.checked,
      spent: today.spent,
      pages: today.pages,
      entry: today.entry && { at: today.entry.at, entry: today.entry.entry },
    },
    record: pregameRecord(nights),
  };
}
