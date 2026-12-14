"use client";

import { useEffect, useState } from "react";
import type { PlayerContext } from "@/lib/context";
import { normName } from "@/lib/pick";
import { researchLeague } from "@/lib/research";

export interface ContextRequest {
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  startsAt: string | null;
}

/** Asked-for context this session; the server caches ESPN too (injuries 20 min, news 30). */
const memo = new Map<string, { at: number; p: Promise<PlayerContext | null> }>();
const FRESH_MS = 10 * 60_000;

const keyOf = (r: ContextRequest) => `${r.league}|${normName(r.player)}|${r.team ?? ""}|${r.startsAt ?? ""}`;

export function fetchPlayerContext(req: ContextRequest): Promise<PlayerContext | null> {
  if (!researchLeague(req.league)) return Promise.resolve(null);
  const key = keyOf(req);
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.p;
  const p = fetch("/api/context", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ players: [req] }),
  })
    .then((res) => (res.ok ? res.json() : null))
    .then((body: { contexts?: PlayerContext[] } | null) => body?.contexts?.[0] ?? null)
    .catch(() => null);
  memo.set(key, { at: Date.now(), p });
  void p.then((c) => {
    if (!c) memo.delete(key);
  });
  return p;
}

/** Injury report, news and tonight's venue for one player: undefined while loading, null when unavailable. */
export function usePlayerContext(req: ContextRequest, enabled = true): PlayerContext | null | undefined {
  const key = keyOf(req);
  const [got, setGot] = useState<{ key: string; c: PlayerContext | null } | null>(null);
  const { league, player, team, opponent, startsAt } = req;
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void fetchPlayerContext({ league, player, team, opponent, startsAt }).then((c) => {
      if (!cancelled) setGot({ key, c });
    });
    return () => {
      cancelled = true;
    };
  }, [key, league, player, team, opponent, startsAt, enabled]);
  return got?.key === key ? got.c : undefined;
}
