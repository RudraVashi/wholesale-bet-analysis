"use client";

import { useEffect, useState } from "react";
import { normName } from "@/lib/pick";
import { researchLeague, type PlayerLogs } from "@/lib/research";

export type LogsResult = PlayerLogs | { name: string; error: string };

/** Logs already asked for this session, so reopening a row is instant. The server caches them too. */
const memo = new Map<string, { at: number; p: Promise<LogsResult> }>();
const FRESH_MS = 30 * 60_000;

export function fetchPlayerLogs(league: string, name: string, team: string | null): Promise<LogsResult> {
  const rl = researchLeague(league);
  if (!rl) return Promise.resolve({ name, error: `No game logs for ${league} yet` });
  const key = `${rl}|${normName(name)}|${team ?? ""}`;
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.p;
  const p = fetch("/api/research", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ league: rl, players: [{ name, team }] }),
  })
    .then((res) => res.json())
    .then((body: { results?: LogsResult[]; error?: { message?: string } }) => body.results?.[0] ?? { name, error: body.error?.message ?? "Research failed" })
    .catch(() => ({ name, error: "Couldn't reach the server" }));
  memo.set(key, { at: Date.now(), p });
  // A failure shouldn't stick for half an hour.
  void p.then((r) => {
    if ("error" in r) memo.delete(key);
  });
  return p;
}

/** One player's last two seasons of game logs, or null while loading. */
export function usePlayerLogs(league: string, name: string, team: string | null, enabled = true): LogsResult | null {
  const key = `${league}|${normName(name)}|${team ?? ""}`;
  const [got, setGot] = useState<{ key: string; r: LogsResult } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void fetchPlayerLogs(league, name, team).then((r) => {
      if (!cancelled) setGot({ key, r });
    });
    return () => {
      cancelled = true;
    };
  }, [key, league, name, team, enabled]);
  return got?.key === key ? got.r : null;
}
