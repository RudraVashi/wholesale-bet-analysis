"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { hasRecent, recentKey, type Recent, type RecentAsk } from "@/lib/recent";

const MIN = 60_000;
/** A player's last games only change when they play, so an answer is good for a while. */
const FRESH_MS = 30 * MIN;
/** Asked again this soon when ESPN didn't answer. */
const RETRY_MS = 5 * MIN;
/** Players per request: the first time in a day each takes a moment, and what's read shows as it comes. */
const PLAYERS = 40;

/** What's been read, for every page and row. `r` is missing when the last try failed. */
const read = new Map<string, { at: number; r?: Recent | null }>();
const asking = new Set<string>();
let version = 0;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

async function ask(asks: RecentAsk[]): Promise<void> {
  const keys = asks.map(recentKey);
  let got: Record<string, Recent | null> = {};
  try {
    const res = await fetch("/api/recent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ asks }) });
    if (res.ok) got = ((await res.json()) as { recent?: Record<string, Recent | null> }).recent ?? {};
  } catch {
    // Tried again later.
  }
  const at = Date.now();
  for (const k of keys) {
    asking.delete(k);
    if (k in got) read.set(k, { at, r: got[k] });
    else read.set(k, { at: at - FRESH_MS + RETRY_MS, r: read.get(k)?.r });
  }
  version += 1;
  for (const l of listeners) l();
}

/** Asks for whoever hasn't been read lately, a batch of players at a time. */
async function askAll(asks: RecentAsk[]): Promise<void> {
  const due = asks.filter((a) => {
    const k = recentKey(a);
    const hit = read.get(k);
    return !asking.has(k) && (!hit || Date.now() - hit.at > FRESH_MS);
  });
  for (const a of due) asking.add(recentKey(a));
  const players = new Map<string, RecentAsk[]>();
  for (const a of due) {
    const k = `${a.league}|${a.player}`;
    players.set(k, [...(players.get(k) ?? []), a]);
  }
  const lists = [...players.values()];
  for (let i = 0; i < lists.length; i += PLAYERS) await ask(lists.slice(i, i + PLAYERS).flat());
}

/**
 * The last games behind each pick still to start, from box scores. The answer is null where box
 * scores can't say (another sport, or a stat they leave out) and undefined until it's read.
 */
export function useRecent(picks: RecentAsk[], now: number): (pick: Pick<RecentAsk, "league" | "player" | "stat">) => Recent | null | undefined {
  const v = useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );
  const asks = useMemo(() => {
    const out = new Map<string, RecentAsk>();
    for (const { league, player, team, stat, startsAt } of picks) {
      const a = { league, player, team, stat, startsAt };
      if (Date.parse(startsAt ?? "") > now && hasRecent(a)) out.set(recentKey(a), a);
    }
    // Tonight's games first.
    return [...out.values()].sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? ""));
  }, [picks, now]);
  const wanted = useMemo(() => JSON.stringify(asks), [asks]);
  const slot = Math.floor(now / RETRY_MS);
  useEffect(() => {
    const list = JSON.parse(wanted) as RecentAsk[];
    if (list.length) void askAll(list);
  }, [wanted, slot]);
  // A new function when something's been read, so whatever uses it is worked out again.
  return useCallback((p) => (hasRecent(p) ? read.get(recentKey(p))?.r : null), [v]); // eslint-disable-line react-hooks/exhaustive-deps
}
