import "server-only";
import { withReadings } from "@/lib/readings";
import { cachedBoards, readBoard } from "@/lib/server/board";
import { extraBooksConfigured, extraBooksHealth, wantedLeagues, withBookQuotes } from "@/lib/server/extra-books";
import { priceOptions } from "@/lib/server/learn";
import { cachedPages, readPages } from "@/lib/server/pages";
import { readReadings } from "@/lib/server/readings";
import { cachedSlots, readSlots } from "@/lib/server/slots";
import type { BoardPayload, PropRow } from "@/lib/types";

/**
 * What the desk has saved of a league's PrizePicks lines: the paid page, game times, and pages bought
 * before games, each line at the number it was last seen with. Spends nothing.
 */
export async function savedBoard(league: string): Promise<BoardPayload> {
  const [board, slots, pages, readings] = await Promise.all([readBoard(league), readSlots(league), readPages(league), readReadings()]);
  const latest = <T extends { rows: PropRow[] }>(x: T): T => ({ ...x, rows: withReadings(x.rows, readings) });
  return { ...latest(board), slots: slots.map(latest), pages: pages.map(latest) };
}

/** Every PrizePicks line saved from paid reads, across leagues, each at the number it was last seen with. */
export async function savedRows(): Promise<PropRow[]> {
  const boards = await Promise.all((await savedLeagues()).map((l) => savedBoard(l.league)));
  return boards.flatMap((b) => [b, ...(b.slots ?? []), ...(b.pages ?? [])].flatMap((x) => x.rows));
}

/**
 * Adds the extra books' prices to every row's quotes, and what the desk has learned about moving
 * prices between numbers. The saved rows stay as the API sent them.
 */
export async function withBooks(p: BoardPayload): Promise<BoardPayload> {
  if (!extraBooksConfigured()) return p;
  const now = Date.now();
  const slots = p.slots ?? [];
  const pages = p.pages ?? [];
  const all = [p, ...slots, ...pages].flatMap((x) => x.rows);
  const [priced, books] = await Promise.all([
    all.length ? priceOptions().then((opts) => withBookQuotes(all, opts, now)) : Promise.resolve(all),
    extraBooksHealth(wantedLeagues(all, now), now),
  ]);
  let i = 0;
  const take = (n: number) => priced.slice(i, (i += n));
  return {
    ...p,
    rows: take(p.rows.length),
    slots: slots.map((s) => ({ ...s, rows: take(s.rows.length) })),
    pages: pages.map((s) => ({ ...s, rows: take(s.rows.length) })),
    books,
  };
}

/** Leagues with anything saved, and how much. */
export async function savedLeagues(): Promise<{ league: string; fetchedAt: string; rows: number }[]> {
  const out = new Map<string, { league: string; fetchedAt: string; rows: number }>();
  for (const s of (await Promise.all([cachedBoards(), cachedSlots(), cachedPages()])).flat()) {
    const b = out.get(s.league);
    out.set(s.league, b ? { league: s.league, rows: b.rows + s.rows, fetchedAt: b.fetchedAt > s.fetchedAt ? b.fetchedAt : s.fetchedAt } : s);
  }
  return [...out.values()];
}
