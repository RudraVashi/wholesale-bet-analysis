import "server-only";
import { slotWindow } from "@/lib/board-games";
import { normalizeRow } from "@/lib/server/board";
import { listKeys, readJson, writeJson } from "@/lib/server/cache";
import { PrizePicksApiError, TASK, ppGet, readUsage } from "@/lib/server/prizepicks-api";
import type { ApiErrorInfo, ApiUsage, PropRow, SlotRead } from "@/lib/types";

/**
 * Loading the Board by game time. /compare can't be asked for one game: it hands back
 * 100 rows of its own choosing per 5 credits (one game at a time, mostly goblins and
 * demons). /projections can be asked for standard lines starting in a window, 100 per
 * credit, without book prices; the extra books price them when the board is read.
 */

/** One read of up to 100 lines costs 1 credit, and max_credits holds it there. */
export const SLOT_CREDITS = 1;
const SLOT_LIMIT = 100;
export const MAX_SLOT_PAGES = 5;
/** A game time's lines are kept until 6 hours after it starts. */
const KEEP_MS = 6 * 3600_000;

type Stored = { league: string; slots: SlotRead[] };
const slotsKey = (league: string) => `slots-${league}`;

function current(slots: SlotRead[], now: number): SlotRead[] {
  return slots.filter((s) => Date.parse(s.startsAt) + KEEP_MS > now);
}

/** Saved game-time reads for a league. Spends nothing. */
export async function readSlots(league: string, now = Date.now()): Promise<SlotRead[]> {
  return current((await readJson<Stored>(slotsKey(league)))?.slots ?? [], now);
}

/** Leagues with game-time reads saved, for the list of cached leagues. */
export async function cachedSlots(now = Date.now()): Promise<{ league: string; fetchedAt: string; rows: number }[]> {
  const out = [];
  for (const k of await listKeys("slots-")) {
    const s = await readJson<Stored>(k);
    const slots = current(s?.slots ?? [], now);
    if (!s || slots.length === 0) continue;
    out.push({
      league: s.league,
      fetchedAt: slots.map((x) => x.fetchedAt).sort().at(-1)!,
      rows: slots.reduce((n, x) => n + x.rows.length, 0),
    });
  }
  return out;
}

type Compact = {
  data?: Record<string, unknown>[];
  meta?: {
    next_cursor?: string | null;
    as_of?: string | null;
    observed_at?: string | null;
    board?: { leagues?: { as_of?: string | null }[] };
  };
};

/** One read of up to 100 standard lines starting at or after `from` and before `to`, of one stat or all: 1 credit. */
export async function fetchLines(
  q: { league: string; from: string; to: string; stat?: string; cursor?: string | null },
  opts: { task: string; useEtag?: boolean; once?: boolean },
) {
  const qs = new URLSearchParams({
    league: q.league,
    tier: "standard",
    start_after: q.from,
    start_before: q.to,
    view: "compact",
    limit: String(SLOT_LIMIT),
    max_credits: String(SLOT_CREDITS),
  });
  if (q.stat) qs.set("stat", q.stat);
  if (q.cursor) qs.set("cursor", q.cursor);
  const { body } = await ppGet<Compact>(`/api/v1/projections?${qs.toString()}`, { ...opts, auth: true });
  const meta = body.meta ?? {};
  return {
    rows: (body.data ?? [])
      .map((r) => normalizeRow(r as Parameters<typeof normalizeRow>[0]))
      .filter((r): r is PropRow => r !== null && r.tier === "standard"),
    next: meta.next_cursor ?? null,
    asOf: meta.board?.leagues?.[0]?.as_of ?? meta.as_of ?? meta.observed_at ?? null,
  };
}

const fetchSlotPage = (league: string, w: { from: string; to: string }, cursor: string | null) =>
  fetchLines({ league, ...w, cursor }, { task: TASK.slot, useEtag: true });

export interface SlotResult {
  slots: SlotRead[];
  usage: ApiUsage;
  note?: string;
  error?: ApiErrorInfo;
}

/**
 * Reads the standard lines of every game starting at `startsAt` (load: the first page, or
 * as many pages as were held before; more: the next page). Spends 1 credit per page; an
 * unchanged page comes back as a free 304.
 */
export async function loadSlot(
  league: string,
  startsAt: string,
  action: "load" | "more",
  opts: { reserve: number; force: boolean },
): Promise<SlotResult> {
  const now = Date.now();
  const slots = await readSlots(league, now);
  const usage = await readUsage();
  const base: SlotResult = { slots, usage };
  const w = slotWindow(startsAt);
  if (!w) return { ...base, error: { code: "bad_time", message: "That game has no start time to read lines by." } };
  if (Date.parse(startsAt) <= now) {
    return { ...base, note: "Those games have started, and PrizePicks takes a game's lines down at the start." };
  }
  const prev = slots.find((s) => s.startsAt === startsAt) ?? null;
  if (action === "more") {
    if (!prev?.nextCursor) return { ...base, note: "Every standard line for that game time is loaded already." };
    if (prev.pages >= MAX_SLOT_PAGES) {
      return { ...base, note: `Holding ${MAX_SLOT_PAGES} pages for that game time already; reload it instead.` };
    }
  }
  const pages = action === "more" ? 1 : Math.min(Math.max(prev?.pages ?? 1, 1), MAX_SLOT_PAGES);
  const cost = pages * SLOT_CREDITS;
  if (!opts.force && usage.creditsRemaining != null && usage.creditsRemaining - cost < opts.reserve) {
    return {
      ...base,
      error: {
        code: "budget_guard",
        message: `This costs up to ${cost} credit${cost === 1 ? "" : "s"} and would leave ${usage.creditsRemaining - cost}, below your reserve of ${opts.reserve}.`,
      },
    };
  }

  try {
    let read: SlotRead;
    if (action === "more") {
      const page = await fetchSlotPage(league, w, prev!.nextCursor);
      const seen = new Set(prev!.rows.map((r) => r.id));
      read = {
        ...prev!,
        fetchedAt: new Date().toISOString(),
        asOf: page.asOf ?? prev!.asOf,
        pages: prev!.pages + 1,
        nextCursor: page.next,
        rows: [...prev!.rows, ...page.rows.filter((r) => !seen.has(r.id))],
      };
    } else {
      const rows: PropRow[] = [];
      const seen = new Set<string>();
      let cursor: string | null = null;
      let held = 0;
      let asOf: string | null = null;
      for (let i = 0; i < pages; i += 1) {
        const page = await fetchSlotPage(league, w, cursor);
        for (const r of page.rows) {
          if (seen.has(r.id)) continue;
          seen.add(r.id);
          rows.push(r);
        }
        held += 1;
        asOf = page.asOf ?? asOf;
        cursor = page.next;
        if (!cursor) break;
      }
      read = { startsAt, ...w, fetchedAt: new Date().toISOString(), asOf, pages: held, nextCursor: cursor, rows };
    }
    const next = [...slots.filter((s) => s.startsAt !== startsAt), read].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    await writeJson<Stored>(slotsKey(league), { league, slots: next });
    const after = await readUsage();
    const spent =
      usage.creditsRemaining != null && after.creditsRemaining != null ? usage.creditsRemaining - after.creditsRemaining : null;
    const n = read.rows.length;
    return {
      slots: next,
      usage: after,
      note:
        `Read ${n} standard line${n === 1 ? "" : "s"}${read.nextCursor ? " so far, with more left" : ""}.` +
        (spent === 0 ? " Nothing changed since the last read, so no credits were spent." : spent != null && spent > 0 ? ` Spent ${spent} credit${spent === 1 ? "" : "s"}.` : ""),
    };
  } catch (err) {
    if (err instanceof PrizePicksApiError) return { ...base, usage: await readUsage(), error: err.info };
    throw err;
  }
}
