import "server-only";
import type { PickCandidate } from "@/lib/pick";
import { lineId, type Readings, type Worths } from "@/lib/readings";
import { readJson, writeJson } from "@/lib/server/cache";
import { ppGet, PrizePicksApiError, TASK } from "@/lib/server/prizepicks-api";
import type { Side } from "@/lib/types";

/** PrizePicks' numbers as last seen (see lib/readings), and the one request that reads a few of them again. */

const KEY = "readings";
const WORTHS = "readings-worths";
/** Kept as long as the saved lines are. */
const KEEP_MS = 6 * 3600_000;

export async function readReadings(now = Date.now()): Promise<Readings> {
  const all = (await readJson<Readings>(KEY)) ?? {};
  return Object.fromEntries(Object.entries(all).filter(([, r]) => !(Date.parse(r.startsAt ?? "") + KEEP_MS <= now)));
}

export async function noteReadings(fresh: Readings, now = Date.now()): Promise<void> {
  if (Object.keys(fresh).length) await writeJson(KEY, { ...(await readReadings(now)), ...fresh });
}

/** What each line was worth at the last few looks. */
export const readWorths = async (): Promise<Worths> => (await readJson<Worths>(WORTHS)) ?? {};
export const saveWorths = (worths: Worths): Promise<void> => writeJson(WORTHS, worths);

interface EntryLink {
  data?: {
    legs?: { projection_id?: string; line?: number; tier?: string; allowed_wager_types?: string | null; observed_at?: string }[];
  };
}

const word = (side: Side) => (side === "over" ? "more" : "less");

/**
 * Reads the numbers of up to 6 picks' lines again: 1 credit, through the request that builds a lineup
 * link. When one of them is off the board, or its side isn't offered anymore, the answer says which and
 * costs nothing: `read` is false then, and the rest can be asked for again. Asks once, so it can't be charged twice.
 */
export async function readAgain(picks: PickCandidate[]): Promise<{ read: boolean; readings: Readings }> {
  const byId = new Map(picks.flatMap((c) => (lineId(c) ? [[c.rowId!, c] as const] : [])));
  const legs = [...byId].map(([id, c]) => `${id}:${word(c.side)}`).join(",");
  const at = new Date().toISOString();
  const base = (c: PickCandidate) => ({ at, line: c.line, was: null, more: true, less: true, startsAt: c.startsAt });
  try {
    const { body } = await ppGet<EntryLink>(`/api/v1/entry-link?legs=${encodeURIComponent(legs)}`, { task: TASK.reread, auth: true, once: true });
    const readings: Readings = {};
    for (const l of body.data?.legs ?? []) {
      const c = byId.get(l.projection_id ?? "");
      if (!c || typeof l.line !== "number") continue;
      const standard = (l.tier ?? "standard") === "standard";
      readings[c.rowId!] = { ...base(c), at: l.observed_at ?? at, line: l.line, less: l.allowed_wager_types !== "over", ...(standard ? {} : { gone: true }) };
    }
    return { read: true, readings };
  } catch (err) {
    const readings: Readings = {};
    for (const p of err instanceof PrizePicksApiError ? err.problems : []) {
      const c = byId.get(p.leg.split(":")[0]!);
      // Anything but a Less that's no longer offered means the standard line is gone.
      if (c) readings[c.rowId!] = { ...base(c), ...(p.reason === "less_not_allowed" ? { less: false } : { gone: true }) };
    }
    if (Object.keys(readings).length === 0) throw err;
    return { read: false, readings };
  }
}
