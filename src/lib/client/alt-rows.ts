"use client";

import { useEffect, useMemo, useState } from "react";
import {
  altChances,
  altLinesFromBoard,
  altLinesFromCheatSheet,
  marketAnchors,
  mergeAltLines,
  playersOf,
  type AltChance,
  type AltLine,
  type AltLogs,
  type MarketAnchor,
} from "@/lib/alt-lines";
import { useAvailability } from "@/lib/client/availability";
import { readBoard, useCheatSheet, useSettings, useStatus } from "@/lib/client/desk";
import { useNow } from "@/lib/client/use-now";
import { normName } from "@/lib/pick";
import { priceRow } from "@/lib/pricing/price-row";
import { impliedMarket, researchLeague, researchLine, type LineResearch, type PlayerLogs } from "@/lib/research";
import type { BoardPayload } from "@/lib/types";

type LogsResult = PlayerLogs | { name: string; error: string };
type Fetched = { fetchedAt: string; byName: Map<string, LogsResult> };

/** A goblin or demon line with its research and the chance the desk gives it. */
export interface AltRow {
  l: AltLine;
  r: LineResearch | null;
  error: string | null;
  /** The chance the desk goes by, and what it rests on. Null when there's nothing to go by, or nothing that fits the player's other numbers. */
  desk: AltChance | null;
}

/** The market's chance for a row: the books' price, else one read off another line (marked ≈). */
export const marketOf = (x: Pick<AltRow, "desk">) => (x.desk && x.desk.from !== "history" ? x.desk.chance : null);

/** Saved PrizePicks boards plus the free cheat sheet: every goblin and demon line the desk can see, and its chance without the player's games. */
export function useAltLines(now: number) {
  const { settings } = useSettings();
  const { status, payouts } = useStatus();
  const cheat = useCheatSheet();
  const leaguesKey = (status?.cachedLeagues ?? []).map((c) => c.league).sort().join(",");
  const [boards, setBoards] = useState<{ key: string; data: BoardPayload[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const leagues = leaguesKey.split(",").filter(Boolean);
    Promise.all(leagues.map((l) => readBoard(l))).then((b) => {
      if (!cancelled) setBoards({ key: leaguesKey, data: b });
    });
    return () => {
      cancelled = true;
    };
  }, [leaguesKey]);
  const priced = useMemo(
    () => (now ? (boards?.data ?? []).map((b) => ({ b, rows: (b.rows ?? []).map((r) => priceRow(r, settings, payouts, now)) })) : []),
    [boards, settings, payouts, now],
  );
  const lines = useMemo(() => {
    if (!now) return [];
    const fromBoards = priced.map(({ b, rows }) => altLinesFromBoard(rows, b.health?.pricesAsOf ?? null));
    const fromSheet = (cheat.data?.sheets ?? []).map(altLinesFromCheatSheet);
    return mergeAltLines([...fromBoards, ...fromSheet]).filter((l) => {
      const t = Date.parse(l.startsAt ?? "");
      return !Number.isFinite(t) || t > now;
    });
  }, [priced, cheat.data, now]);
  // Every line the books do price, to read unpriced goblins and demons off.
  const anchors = useMemo(() => marketAnchors(priced.flatMap((p) => p.rows), cheat.data?.sheets ?? []), [priced, cheat.data]);
  const chances = useMemo(() => altChances(lines, anchors), [lines, anchors]);
  const sheetAsOf = (cheat.data?.sheets ?? []).map((s) => s.pricesAsOf).filter(Boolean).sort().pop() ?? null;
  return { lines, anchors, chances, ready: !cheat.loading && boards?.key === leaguesKey && status != null, sheetAsOf, reloadCheat: cheat.reload, cheatLoading: cheat.loading };
}

/** Two seasons of logs for every player on the chosen league's board (ESPN, free, cached on the server). */
function useLogs(league: string, players: { name: string; team: string | null }[], enabled: boolean) {
  const [store, setStore] = useState<Record<string, Fetched | { error: string }>>({});
  const [nonce, setNonce] = useState(0);
  const key = `${league}|${players.map((p) => normName(p.name)).sort().join(",")}|${nonce}`;
  const rl = researchLeague(league);
  useEffect(() => {
    if (!enabled || !rl || players.length === 0 || store[key]) return;
    let cancelled = false;
    fetch("/api/research", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ league: rl, players }),
    })
      .then((res) => res.json())
      .then((body: { fetchedAt?: string; results?: LogsResult[]; error?: { message?: string } }) => {
        if (cancelled) return;
        if (!body.results) {
          setStore((s) => ({ ...s, [key]: { error: body.error?.message ?? "Research failed" } }));
          return;
        }
        const byName = new Map(body.results.map((r) => [normName(r.name), r]));
        setStore((s) => ({ ...s, [key]: { fetchedAt: body.fetchedAt ?? new Date().toISOString(), byName } }));
      })
      .catch(() => {
        if (!cancelled) setStore((s) => ({ ...s, [key]: { error: "Couldn't reach the server" } }));
      });
    return () => {
      cancelled = true;
    };
    // store is read only to skip work already done.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, rl]);
  const got = store[key];
  // Keep showing the last result for this league while a bigger player list loads.
  const fallback = Object.entries(store)
    .filter(([k, v]) => k.startsWith(`${league}|`) && "byName" in v)
    .map(([, v]) => v as Fetched)
    .pop();
  return {
    data: got && "byName" in got ? got : (fallback ?? null),
    error: got && "error" in got ? got.error : null,
    loading: Boolean(enabled && rl && players.length > 0 && !got),
    refresh: () => setNonce((n) => n + 1),
  };
}

/** One sport's goblins and demons, priced. Both versions of the page run on this, so they can't disagree. */
export function useAltRows() {
  const now = useNow(60_000);
  const { lines, anchors, ready, sheetAsOf, reloadCheat, cheatLoading } = useAltLines(now);
  // Who may not play, from the injury report.
  const { find: findPlayer } = useAvailability();
  const leagues = useMemo(() => [...new Set(lines.map((l) => l.league))].sort((a, b) => Number(!researchLeague(a)) - Number(!researchLeague(b)) || a.localeCompare(b)), [lines]);
  const [picked, setLeague] = useState<string | null>(null);
  const league = picked && leagues.includes(picked) ? picked : (leagues[0] ?? "NBA");
  const inLeague = useMemo(() => lines.filter((l) => l.league === league), [lines, league]);
  const players = useMemo(() => playersOf(inLeague), [inLeague]);
  const rl = researchLeague(league);
  const logs = useLogs(league, players, ready);

  const rows: AltRow[] = useMemo(() => {
    const read = inLeague.map((l) => {
      const res = logs.data?.byName.get(normName(l.player));
      if (!rl || !res) return { l, r: null, error: rl ? null : "No game logs for this sport yet", logs: {} };
      if ("error" in res) return { l, r: null, error: res.error, logs: {} };
      const r = researchLine(rl, l.stat, l.line, res.logs, l.opponent, l.startsAt);
      const byLogs = (a: MarketAnchor) => impliedMarket(rl, l.stat, res.logs, a, l.line);
      return { l, r, error: r.supported ? null : "No logs for this stat", logs: { history: r.history, ...(r.supported ? { byLogs } : {}) } };
    });
    const logsOf = new Map<string, AltLogs>(read.map((x) => [x.l.key, x.logs]));
    const chances = altChances(inLeague, anchors, (l) => logsOf.get(l.key) ?? {});
    return read.map(({ l, r, error }) => ({ l, r, error, desk: chances.get(l.key) ?? null }));
  }, [inLeague, logs.data, rl, anchors]);

  return {
    /** Every sport's lines. */
    lines,
    league,
    leagues,
    setLeague,
    rows,
    rl,
    players,
    logs,
    findPlayer,
    ready,
    now,
    sheetAsOf,
    checking: cheatLoading || logs.loading,
    /** Newer prices and logs; costs nothing. */
    checkAgain: () => {
      void reloadCheat(true);
      logs.refresh();
    },
  };
}
