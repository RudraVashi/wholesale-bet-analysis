"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStored } from "@/lib/client/store";
import type { GameBoardPayload, GameLeague, GameMarket, LegPick, TeamSide } from "@/lib/gamelines";
import type { LedgerBet } from "@/lib/ledger";
import type { GradeOutcome } from "@/lib/grade";
import { withClose, withLocked, type PickRecord, type PickResult } from "@/lib/pick";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import { DEFAULT_SETTINGS, mergeSettings, type DeskSettings } from "@/lib/settings";
import type { BoardPayload, CheatSheetPayload, ExtraBooksHealth, PayoutTable, Side, StatusPayload, Tier } from "@/lib/types";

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
  /** Puts a pick in another's place. If the new one's line is on the slip already, that copy makes way. */
  const replace = useCallback(
    (id: string, leg: SlipLeg) =>
      setLegs((prev) =>
        prev.some((l) => l.id === id) ? prev.filter((l) => l.id === id || l.rowId !== leg.rowId).map((l) => (l.id === id ? leg : l)) : prev,
      ),
    [setLegs],
  );
  /** Puts a whole slip in place of this one. */
  const fill = useCallback((next: SlipLeg[]) => setLegs(next.slice(0, MAX_LEGS)), [setLegs]);
  const clear = useCallback(() => setLegs([]), [setLegs]);
  const has = useCallback((id: string) => legs.some((l) => l.id === id), [legs]);
  return { legs, add, remove, replace, fill, clear, has, hydrated };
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
  /** Puts a removed bet back where it was. */
  const putBack = useCallback((bet: LedgerBet, at: number) => setBets((prev) => [...prev.slice(0, at), bet, ...prev.slice(at)]), [setBets]);
  const replaceAll = useCallback((next: LedgerBet[]) => setBets(next), [setBets]);
  return { bets, add, update, remove, putBack, replaceAll, hydrated };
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
/** Newest prices-as-of time across the cheat sheet's sports. */
export function newestSheetPrices(data: CheatSheetPayload | null): string | null {
  return (data?.sheets ?? []).map((s) => s.pricesAsOf).filter((t): t is string => Boolean(t)).sort().pop() ?? null;
}

export interface SheetCheck {
  /** When "Check again" finished. */
  at: string;
  /** Newest prices before and after. */
  before: string | null;
  after: string | null;
  failed: boolean;
}

/** Away from the page for this long, what it shows is looked at again when you're back. */
const AWAY_MS = 30_000;

/**
 * The free cheat sheet. reload(true) is "Check again": it reads past the
 * server's 10-minute cache and reports whether newer prices came back.
 * `again`: you've just opened the page, or are back on it, and the numbers of the best picks are being looked at again.
 */
export function useCheatSheet() {
  const [data, setData] = useState<CheatSheetPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [again, setAgain] = useState(false);
  const [lastCheck, setLastCheck] = useState<SheetCheck | null>(null);
  const current = useRef<CheatSheetPayload | null>(null);
  const lastAsked = useRef(0);
  const reload = useCallback(async (fresh = false) => {
    setLoading(true);
    lastAsked.current = Date.now();
    const before = newestSheetPrices(current.current);
    try {
      const res = await fetch(fresh ? "/api/cheat-sheet?now=1&fresh=1" : "/api/cheat-sheet", { cache: "no-store" });
      const next = (await res.json()) as CheatSheetPayload;
      current.current = next;
      setData(next);
      if (fresh) setLastCheck({ at: new Date().toISOString(), before, after: newestSheetPrices(next), failed: false });
    } catch {
      if (fresh) setLastCheck({ at: new Date().toISOString(), before, after: before, failed: true });
      else {
        current.current = null;
        setData(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);
  /** Quietly: no spinner, and a failed try keeps what's shown. `look`: the answer waits for the best picks' numbers to be looked at again. */
  const ask = useCallback(async (look: boolean) => {
    if (look) setAgain(true);
    try {
      const res = await fetch(look ? "/api/cheat-sheet?now=1" : "/api/cheat-sheet", { cache: "no-store" });
      if (!res.ok) return;
      const next = (await res.json()) as CheatSheetPayload;
      current.current = next;
      setData(next);
    } catch {
      // Keep what's shown.
    } finally {
      if (look) setAgain(false);
    }
  }, []);
  // What was read last is up at once. Looking again takes a few seconds.
  useEffect(() => {
    void reload().then(() => ask(true));
  }, [reload, ask]);
  // The server is reading the extra books after answering: ask again once they're likely in (a few times at most).
  const followUps = useRef(0);
  useEffect(() => {
    if (!data?.books?.refreshing) {
      followUps.current = 0;
      return;
    }
    if (followUps.current >= 6) return;
    const t = setTimeout(() => {
      followUps.current += 1;
      void ask(false);
    }, 15_000);
    return () => clearTimeout(t);
  }, [data, ask]);
  // The sheet is free and rebuilt every few minutes: while the page is in view, ask again
  // once the server's 10-minute copy has run out. Back on it from an app, sooner: the numbers there move within minutes.
  useEffect(() => {
    const due = (after: number, look: boolean) => {
      if (document.visibilityState !== "visible" || Date.now() - lastAsked.current < after) return;
      lastAsked.current = Date.now();
      void ask(look);
    };
    const t = setInterval(() => due(askEvery(current.current?.pregame?.every), false), 30_000);
    const back = () => due(AWAY_MS, true);
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", back);
    };
  }, [ask]);
  return { data, loading, reload, lastCheck, again };
}

/** How often an open page asks for the free sheet again: the server keeps its copy this long. */
const SHEET_EVERY_MS = 10 * 60_000;
/** Sooner while the server checks the games by itself: twice for each of its looks, so what's shown is never a whole one behind. */
const askEvery = (looks: number | null | undefined): number => (looks == null ? SHEET_EVERY_MS : Math.min(SHEET_EVERY_MS, Math.max(60_000, looks / 2)));

/**
 * Extra books (PropLine, ParlayAPI, SportsGameOdds, OddsPapi): how they stand (GET spends nothing) and "Read now",
 * which spends from their free allowances.
 */
export function useExtraBooks() {
  const [health, setHealth] = useState<ExtraBooksHealth | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/books", { cache: "no-store" });
      if (res.ok) setHealth((await res.json()) as ExtraBooksHealth);
    } catch {
      // Keep what's shown.
    }
  }, []);
  const readNow = useCallback(async (): Promise<ExtraBooksHealth | null> => {
    setBusy(true);
    try {
      const res = await fetch("/api/books", { method: "POST" });
      if (!res.ok) return null;
      const next = (await res.json()) as ExtraBooksHealth;
      setHealth(next);
      return next;
    } catch {
      return null;
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return { health, busy, readNow, reload: load };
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
  /** A grade set by hand: auto-grading won't change it, even back to open. */
  const grade = useCallback(
    (id: string, result: PickResult) =>
      setRecords((prev) => prev.map((r) => (r.id === id ? { ...r, result, gradedBy: "hand" as const } : r))),
    [setRecords],
  );
  /** Grades from box scores; only open records that weren't set by hand change. */
  const autoGrade = useCallback(
    (outcomes: GradeOutcome[]) => {
      const done = new Map(outcomes.filter((o) => o.result != null).map((o) => [o.id, o]));
      if (!done.size) return;
      setRecords((prev) =>
        prev.map((r) => {
          const o = done.get(r.id);
          if (!o || !o.result || r.result !== "open" || r.gradedBy === "hand") return r;
          return { ...r, result: o.result, gradedBy: "auto" as const, actual: o.actual, gradeNote: o.note };
        }),
      );
    },
    [setRecords],
  );
  /** Notes the newest pre-game prices of records as their close (for "beat the market"). */
  const noteClose = useCallback(
    (updates: { id: string; fair: number; pricesAsOf: string | null }[], now: number) =>
      setRecords((prev) => {
        const byId = new Map(updates.map((u) => [u.id, u]));
        let changed = false;
        const next = prev.map((r) => {
          const p = byId.get(r.id);
          if (!p) return r;
          const u = withClose(r, p.fair, p.pricesAsOf, now);
          if (!u) return r;
          changed = true;
          return u;
        });
        return changed ? next : prev;
      }),
    [setRecords],
  );
  return { records, lock, grade, autoGrade, noteClose, hydrated };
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

/** Reads one game time's standard lines (slot) or its next 100 (slot-more). Spends credits. */
export async function loadSlot(
  league: string,
  startsAt: string,
  more: boolean,
  reserve: number,
  force: boolean,
): Promise<BoardPayload> {
  const res = await fetch("/api/board", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ league, action: more ? "slot-more" : "slot", startsAt, reserve, force }),
  });
  return (await res.json()) as BoardPayload;
}

export function newId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
