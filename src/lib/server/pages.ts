import "server-only";
import { PAGE_LINES, type PageWindow } from "@/lib/pregame";
import { listKeys, readJson, writeJson } from "@/lib/server/cache";
import { TASK } from "@/lib/server/prizepicks-api";
import { fetchLines } from "@/lib/server/slots";
import type { StatPage } from "@/lib/types";

/**
 * Lines the check before games buys: up to 100 of one stat's standard lines, for games that start
 * close together, 1 credit a page. Kept until 6 hours after the last of those games starts.
 */

const KEEP_MS = 6 * 3600_000;

type Stored = { league: string; pages: StatPage[] };
const pagesKey = (league: string) => `pages-${league}`;

const current = (s: Stored | null, now: number) => (s?.pages ?? []).filter((p) => Date.parse(p.to) + KEEP_MS > now);

/** Saved pages for a league. Spends nothing. */
export async function readPages(league: string, now = Date.now()): Promise<StatPage[]> {
  return current(await readJson<Stored>(pagesKey(league)), now);
}

/** Leagues with pages saved, for the list of cached leagues. */
export async function cachedPages(now = Date.now()): Promise<{ league: string; fetchedAt: string; rows: number }[]> {
  const out = [];
  for (const k of await listKeys("pages-")) {
    const s = await readJson<Stored>(k);
    const pages = current(s, now);
    if (!s || pages.length === 0) continue;
    out.push({
      league: s.league,
      fetchedAt: pages.map((p) => p.fetchedAt).sort().at(-1)!,
      rows: pages.reduce((n, p) => n + p.rows.length, 0),
    });
  }
  return out;
}

/** Buys a page and saves it. Asks once, so it can't be charged twice. */
export async function buyPage({ league, stat, from, to }: PageWindow): Promise<StatPage> {
  const got = await fetchLines({ league, stat, from, to }, { task: TASK.pregame, once: true });
  const now = Date.now();
  const page: StatPage = { stat, from, to, fetchedAt: new Date(now).toISOString(), asOf: got.asOf, more: got.next != null, rows: got.rows.slice(0, PAGE_LINES) };
  await writeJson<Stored>(pagesKey(league), { league, pages: [...(await readPages(league, now)), page] });
  return page;
}
