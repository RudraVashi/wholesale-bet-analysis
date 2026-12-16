"use client";

import { useMemo, useState } from "react";
import { comboKey, newId, useCombo, useGames, useLedger, useSettings, type ComboLeg } from "@/lib/client/desk";
import { useNow } from "@/lib/client/use-now";
import { ageSeconds } from "@/lib/format";
import {
  comboMath,
  gameFair,
  gameLeague,
  legChance,
  legEv,
  legLabel,
  parsePayout,
  sideFair,
  weakestLeg,
  type GameBoardPayload,
  type GameFair,
  type GameLeague,
  type GameLine,
  type GameMarket,
  type LegPick,
} from "@/lib/gamelines";
import type { LedgerBet } from "@/lib/ledger";

/** A team, spread or total that was tapped. */
export interface PickTarget {
  g: GameLine;
  market: GameMarket;
  pick: LegPick;
  line: number | null;
}

type LegSpot = Pick<ComboLeg, "gameId" | "market" | "pick" | "line">;
/** The market's chance of a leg right now (and of a tie), when its league has loaded. */
export type ChanceNow = (leg: LegSpot) => { win: number; push: number } | null;

/** Market chance and push chance for any leg, from the game as last loaded. */
function chanceOf(g: GameLine | undefined, fair: GameFair | null | undefined, leg: Pick<ComboLeg, "market" | "pick" | "line">) {
  if (!g) return null;
  if (leg.market === "moneyline") return fair && (leg.pick === "away" || leg.pick === "home") ? { win: sideFair(fair, leg.pick), push: 0 } : null;
  return leg.line == null ? null : legChance(g, leg.market, leg.pick, leg.line);
}

/** A league's games with their market chances, and the picks made on them. Both Games pages run on this. */
export function useGameDesk() {
  const { settings } = useSettings();
  const now = useNow(30_000);
  const [league, setLeague] = useState<GameLeague>("NBA");
  const [query, setQuery] = useState("");
  const { data, loading, reload } = useGames(league);
  const { combo, toggle } = useCombo();
  // Prices seen per league this visit, so combo legs from other leagues stay live.
  const [seen, setSeen] = useState<Partial<Record<GameLeague, GameBoardPayload>>>({});
  if (data && seen[data.league] !== data) setSeen((s) => ({ ...s, [data.league]: data }));

  const shown = data?.league === league ? data : null;
  const { fairs, byId } = useMemo(() => {
    const fairs = new Map<string, GameFair | null>();
    const byId = new Map<string, GameLine>();
    for (const b of Object.values(seen))
      for (const g of b?.games ?? []) {
        fairs.set(g.id, gameFair(g, settings.bookWeights));
        byId.set(g.id, g);
      }
    return { fairs, byId };
  }, [seen, settings.bookWeights]);

  const q = query.trim().toLowerCase();
  const games = (shown?.games ?? []).filter((g) => !q || `${g.away.name} ${g.home.name} ${g.away.code} ${g.home.code}`.toLowerCase().includes(q));

  const selected = (gameId: string, market: GameMarket, pick: LegPick) => combo.legs.some((l) => l.gameId === gameId && l.market === market && l.pick === pick);
  const chance: ChanceNow = (leg) => chanceOf(byId.get(leg.gameId), fairs.get(leg.gameId), leg);
  function pick({ g, market, pick, line }: PickTarget) {
    const c = chanceOf(g, fairs.get(g.id), { market, pick, line });
    if (!c) return;
    const prev = combo.legs.find((l) => comboKey(l) === comboKey({ gameId: g.id, market }));
    const team = pick === "away" ? g.away.name : pick === "home" ? g.home.name : pick === "over" ? "Over" : "Under";
    const opponent = pick === "away" ? g.home.name : pick === "home" ? g.away.name : "";
    // Re-tapping the same pick removes it, even if its line was edited in the checker.
    const sameLine = prev && prev.pick === pick ? prev.line : line;
    toggle({
      gameId: g.id,
      league: g.league,
      market,
      pick,
      line: market === "moneyline" ? null : sameLine,
      team,
      opponent,
      away: g.away.code,
      home: g.home.code,
      startsAt: g.startsAt,
      fairAtAdd: prev && prev.pick === pick ? prev.fairAtAdd : c.win,
      // Switching picks keeps nothing: the other side pays differently.
      payout: prev?.pick === pick ? prev.payout : "",
      addedAt: new Date().toISOString(),
    });
  }

  const comboChances = combo.legs.map((l) => chance(l)?.win ?? null);
  return {
    now,
    league,
    setLeague,
    unit: gameLeague(league)?.unit ?? "points",
    query,
    setQuery,
    /** The search as typed, trimmed and lower-cased. */
    q,
    /** This league's payload; null until it loads. */
    shown,
    games,
    fairs,
    loading,
    reload,
    fetchedAge: now && shown?.fetchedAt ? ageSeconds(shown.fetchedAt, now) : null,
    errors: (shown?.sources ?? []).filter((s) => !s.ok),
    combo,
    selected,
    pick,
    chance,
    /** Chance every combo leg hits, when they're all live. */
    comboAll: comboChances.every((c) => c != null) ? comboChances.reduce<number>((p, c) => p * c!, 1) : null,
  };
}

/** The bet being checked: its legs priced now, what it should pay, and what the app's payout makes of it. */
export function useComboDesk(chance: ChanceNow) {
  const store = useCombo();
  const { combo } = store;
  const ledger = useLedger();
  const [savedId, setSavedId] = useState<string | null>(null);

  const legs = combo.legs.map((l) => {
    const live = chance(l);
    const fair = live?.win ?? l.fairAtAdd;
    const payout = parsePayout(l.payout);
    return { leg: l, key: comboKey(l), fair, push: live?.push ?? 0, live: live != null, payout, ev: payout != null ? legEv(fair, payout) : null };
  });
  const priced = legs.map((l) => ({ fair: l.fair, payout: l.payout }));
  const math = comboMath(priced, parsePayout(combo.comboPayout));
  const stake = Number(combo.stake);
  const stakeOk = Number.isFinite(stake) && stake > 0;
  const games = new Map<string, number>();
  for (const l of legs) games.set(l.leg.gameId, (games.get(l.leg.gameId) ?? 0) + 1);

  /** Saves it to the ledger as placed; it grades itself from the final scores. Returns whether it did. */
  function save(amount = stake): boolean {
    if (!(Number.isFinite(amount) && amount > 0) || math.payout == null || legs.length === 0) return false;
    const bet: LedgerBet = {
      id: newId("bet"),
      placedAt: new Date().toISOString(),
      kind: "straight",
      venue: "game-lines",
      label: legs.length === 1 ? legLabel(legs[0]!.leg) : `${legs.length}-leg combo`,
      stake: amount,
      decimal: math.payout,
      fairAtPlacement: math.hitAll,
      closingFair: null,
      legs: legs.map((l) => ({ label: legLabel(l.leg), fair: l.fair, result: "open" })),
      gameLegs: legs.map((l) => ({
        gameId: l.leg.gameId,
        league: l.leg.league,
        market: l.leg.market,
        pick: l.leg.pick,
        line: l.leg.line,
        startsAt: l.leg.startsAt,
      })),
      result: "open",
    };
    ledger.add(bet);
    setSavedId(bet.id);
    return true;
  }

  return {
    ...store,
    legs,
    math,
    weak: weakestLeg(priced, math.comboBoost),
    stake,
    stakeOk,
    winAmount: stakeOk && math.payout != null ? stake * math.payout : null,
    /** Two or more legs on one game, so they don't hit independently. */
    sameGame: [...games.values()].some((n) => n > 1),
    /** A leg can land exactly on its line. */
    pushes: legs.some((l) => l.push > 0.001),
    save,
    saved: savedId != null && ledger.bets.some((b) => b.id === savedId),
    clearAll: () => {
      store.clear();
      setSavedId(null);
    },
  };
}
