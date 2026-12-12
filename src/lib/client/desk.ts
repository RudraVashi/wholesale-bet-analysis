"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useStored } from "@/lib/client/store";
import type { GameBoardPayload, GameLeague, GameMarket, LegPick, TeamSide } from "@/lib/gamelines";
import type { LedgerBet } from "@/lib/ledger";
import { withLocked, type PickRecord, type PickResult } from "@/lib/pick";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import { DEFAULT_SETTINGS, mergeSettings, type DeskSettings } from "@/lib/settings";
import type { BoardPayload, CheatSheetPayload, PayoutTable, Side, StatusPayload, Tier } from "@/lib/types";

const SETTINGS_KEY = "desk.settings.v1";
const SLIP_KEY = "desk.slip.v1";
const LEDGER_KEY = "desk.ledger.v1";
const PICKS_KEY = "desk.picks.v1";
const COMBO_KEY = "desk.combo.v1";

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

/** Game-winner prices for one league (Kalshi and Polymarket; free). */
export function useGames(league: GameLeague) {
  const [data, setData] = useState<GameBoardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(
    async (fresh: boolean) => {
      setLoading(true);
      try {
        const res = await fetch(`/api/games?league=${league}${fresh ? "&fresh=1" : ""}`, { cache: "no-store" });
        const body = (await res.json()) as GameBoardPayload & { error?: unknown };
        setData(body.error ? null : body);
      } catch {
        // Keep the last prices if the server is briefly unreachable.
      } finally {
        setLoading(false);
      }
    },
    [league],
  );
  useEffect(() => {
    void load(false);
  }, [load]);
  const reload = useCallback(() => load(true), [load]);
  return { data, loading, reload };
}

/** One team to win, as added to the combo checker. */
export interface ComboLeg {
  gameId: string;
  league: GameLeague;
  market: GameMarket;
  pick: LegPick;
  /** Spread: the handicap on the team picked (−8.5). Total: the line. Null for moneylines. */
  line: number | null;
  /** The team picked, or "Over"/"Under" for totals. */
  team: string;
  opponent: string;
  away: string;
  home: string;
  startsAt: string | null;
  /** Market chance when added (or when the line was last changed): shows how the price has moved. */
  fairAtAdd: number;
  /** What the user's app pays for this pick, as typed (1.96x, +150, 51¢). */
  payout: string;
  addedAt: string;
}

export interface ComboState {
  legs: ComboLeg[];
  /** What the app pays for the whole combo, as typed. Blank: the legs multiplied. */
  comboPayout: string;
  stake: string;
}

export const MAX_COMBO_LEGS = 12;
const EMPTY_COMBO: ComboState = { legs: [], comboPayout: "", stake: "10" };

/** One leg per game and market. */
export const comboKey = (l: Pick<ComboLeg, "gameId" | "market">) => `${l.gameId}|${l.market}`;

type StoredLeg = Partial<ComboLeg> & { side?: TeamSide };
/** Combos saved before spreads and totals were moneylines with a `side`. */
function upgradeLeg(l: StoredLeg): ComboLeg {
  const market = l.market ?? "moneyline";
  return {
    gameId: l.gameId ?? "",
    league: (l.league ?? "NBA") as GameLeague,
    market,
    pick: l.pick ?? l.side ?? "home",
    line: market === "moneyline" ? null : (l.line ?? null),
    team: l.team ?? "",
    opponent: l.opponent ?? "",
    away: l.away ?? (l.side === "away" ? (l.team ?? "") : (l.opponent ?? "")),
    home: l.home ?? (l.side === "home" ? (l.team ?? "") : (l.opponent ?? "")),
    startsAt: l.startsAt ?? null,
    fairAtAdd: l.fairAtAdd ?? 0.5,
    payout: l.payout ?? "",
    addedAt: l.addedAt ?? new Date(0).toISOString(),
  };
}

export function useCombo() {
  const [stored, setCombo, hydrated] = useStored(COMBO_KEY, EMPTY_COMBO);
  const combo = useMemo(() => ({ ...stored, legs: stored.legs.map((l) => upgradeLeg(l as StoredLeg)) }), [stored]);
  /** Adds a pick; tapping it again removes it, and tapping another pick in the same market switches to it. */
  const toggle = useCallback(
    (leg: ComboLeg) =>
      setCombo((prev) => {
        const legs = prev.legs.map((l) => upgradeLeg(l as StoredLeg));
        const key = comboKey(leg);
        const same = legs.find((l) => comboKey(l) === key);
        if (same && same.pick === leg.pick && same.line === leg.line) return { ...prev, legs: legs.filter((l) => comboKey(l) !== key) };
        if (same) return { ...prev, legs: legs.map((l) => (comboKey(l) === key ? leg : l)) };
        if (legs.length >= MAX_COMBO_LEGS) return prev;
        return { ...prev, legs: [...legs, leg] };
      }),
    [setCombo],
  );
  const patchLeg = useCallback(
    (key: string, patch: Partial<ComboLeg>) =>
      setCombo((prev) => ({
        ...prev,
        legs: prev.legs.map((l) => upgradeLeg(l as StoredLeg)).map((l) => (comboKey(l) === key ? { ...l, ...patch } : l)),
      })),
    [setCombo],
  );
  const setLegPayout = useCallback((key: string, payout: string) => patchLeg(key, { payout }), [patchLeg]);
  /** A new line is a new price: the move-since-added restarts from the price at that line. */
  const setLegLine = useCallback((key: string, line: number, fairNow: number | null) => patchLeg(key, fairNow != null ? { line, fairAtAdd: fairNow } : { line }), [patchLeg]);
  const remove = useCallback(
    (key: string) => setCombo((prev) => ({ ...prev, legs: prev.legs.map((l) => upgradeLeg(l as StoredLeg)).filter((l) => comboKey(l) !== key) })),
    [setCombo],
  );
  const setComboPayout = useCallback((comboPayout: string) => setCombo((prev) => ({ ...prev, comboPayout })), [setCombo]);
  const setStake = useCallback((stake: string) => setCombo((prev) => ({ ...prev, stake })), [setCombo]);
  const clear = useCallback(() => setCombo((prev) => ({ ...EMPTY_COMBO, stake: prev.stake })), [setCombo]);
  return { combo, toggle, setLegPayout, setLegLine, remove, setComboPayout, setStake, clear, hydrated };
}

export function usePickHistory() {
  const [records, setRecords, hydrated] = useStored(PICKS_KEY, NO_PICKS);
  /** Locks a record: the first pick (or lean) of a game day is the one that counts. */
  const lock = useCallback(
    (rec: PickRecord) => setRecords((prev) => withLocked(prev, rec)),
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
