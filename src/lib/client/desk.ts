"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useStored } from "@/lib/client/store";
import type { LedgerBet } from "@/lib/ledger";
import type { PickRecord, PickResult } from "@/lib/pick";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import { DEFAULT_SETTINGS, mergeSettings, type DeskSettings } from "@/lib/settings";
import type { BoardPayload, CheatSheetPayload, PayoutTable, Side, StatusPayload, Tier } from "@/lib/types";

const SETTINGS_KEY = "desk.settings.v1";
const SLIP_KEY = "desk.slip.v1";
const LEDGER_KEY = "desk.ledger.v1";
const PICKS_KEY = "desk.picks.v1";

const NO_SETTINGS: Partial<DeskSettings> | null = null;
const NO_LEGS: SlipLeg[] = [];
const NO_BETS: LedgerBet[] = [];
const NO_PICKS: PickRecord[] = [];

export function useSettings() {
  const [saved, setSaved, hydrated] = useStored(SETTINGS_KEY, NO_SETTINGS);
  const settings = useMemo(() => mergeSettings(saved), [saved]);
  const update = useCallback(
    (patch: Partial<DeskSettings>) => setSaved((prev) => ({ ...mergeSettings(prev), ...patch })),
    [setSaved],
  );
  const reset = useCallback(() => setSaved(DEFAULT_SETTINGS), [setSaved]);
  return { settings, update, reset, hydrated };
}

export interface SlipLeg {
  id: string;
  rowId: string;
  league: string;
  side: Side;
  player: string;
  team: string | null;
  opponent: string | null;
  stat: string;
  line: number;
  tier: Tier;
  fixtureId: string | null;
  startsAt: string | null;
  fairAtAdd: number;
  addedAt: string;
}

export const MAX_LEGS = 6;

export function useSlip() {
  const [legs, setLegs, hydrated] = useStored(SLIP_KEY, NO_LEGS);
  const add = useCallback(
    (leg: SlipLeg) =>
      setLegs((prev) => {
        // One pick per player and stat: replace the other side if present.
        const rest = prev.filter((l) => l.rowId !== leg.rowId);
        if (rest.length >= MAX_LEGS) return prev;
        return [...rest, leg];
      }),
    [setLegs],
  );
  const remove = useCallback((id: string) => setLegs((prev) => prev.filter((l) => l.id !== id)), [setLegs]);
  const clear = useCallback(() => setLegs([]), [setLegs]);
  const has = useCallback((id: string) => legs.some((l) => l.id === id), [legs]);
  return { legs, add, remove, clear, has, hydrated };
}

export function useLedger() {
  const [bets, setBets, hydrated] = useStored(LEDGER_KEY, NO_BETS);
  const add = useCallback((bet: LedgerBet) => setBets((prev) => [bet, ...prev]), [setBets]);
  const update = useCallback(
    (id: string, patch: Partial<LedgerBet>) =>
      setBets((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b))),
    [setBets],
  );
  const remove = useCallback((id: string) => setBets((prev) => prev.filter((b) => b.id !== id)), [setBets]);
  const replaceAll = useCallback((next: LedgerBet[]) => setBets(next), [setBets]);
  return { bets, add, update, remove, replaceAll, hydrated };
}

/** Status (credits, coverage, payout table). Free to load. */
export function useStatus() {
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/status", { cache: "no-store" });
      setStatus((await res.json()) as StatusPayload);
    } catch {
      // Server unreachable (e.g. restarting): keep the last status rather than throwing.
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  const payouts: PayoutTable = status?.payouts ?? FALLBACK_PAYOUTS;
  return { status, payouts, loading, reload };
}

/** The API's free public cheat sheet (every sport). Keyless: spends no credits. */
export function useCheatSheet() {
  const [data, setData] = useState<CheatSheetPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/cheat-sheet", { cache: "no-store" });
      setData((await res.json()) as CheatSheetPayload);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, loading, reload };
}

export function usePickHistory() {
  const [records, setRecords, hydrated] = useStored(PICKS_KEY, NO_PICKS);
  /** Adds a record unless that game day already has one: the first pick of a day is the one that counts. */
  const lock = useCallback(
    (rec: PickRecord) => setRecords((prev) => (prev.some((r) => r.day === rec.day) ? prev : [rec, ...prev])),
    [setRecords],
  );
  const grade = useCallback(
    (id: string, result: PickResult) => setRecords((prev) => prev.map((r) => (r.id === id ? { ...r, result } : r))),
    [setRecords],
  );
  return { records, lock, grade, hydrated };
}

/** Cached board for one league. Reading spends nothing. */
export async function readBoard(league: string): Promise<BoardPayload> {
  const res = await fetch(`/api/board?league=${encodeURIComponent(league)}`, { cache: "no-store" });
  return (await res.json()) as BoardPayload;
}

export async function refreshBoard(
  league: string,
  action: "reload" | "more",
  reserve: number,
  force: boolean,
): Promise<BoardPayload> {
  const res = await fetch("/api/board", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ league, action, reserve, force }),
  });
  return (await res.json()) as BoardPayload;
}

export function newId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
