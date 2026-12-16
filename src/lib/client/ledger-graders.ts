"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { requestGrades } from "@/lib/client/grade";
import type { GameResult } from "@/lib/gamelines";
import { readyToGrade, type GradeRequest } from "@/lib/grade";
import { applyLegGrades, gradableLegs, gradeGameBet, legGradeId, type LedgerBet } from "@/lib/ledger";

type Update = (id: string, patch: Partial<LedgerBet>) => void;

/** Games usually settle on Kalshi within an hour of the final whistle; don't ask before then. */
const GRADE_AFTER_MS = 2.5 * 3600_000;

/** Runs a check once the ledger has loaded, and again on demand. */
function useChecks(hydrated: boolean, run: () => Promise<void>) {
  const [checking, setChecking] = useState(false);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const check = useCallback(async () => {
    setChecking(true);
    try {
      await run();
    } catch {
      // Offline, or the source is down: try again later.
    } finally {
      setChecking(false);
      setCheckedAt(Date.now());
    }
  }, [run]);
  const ran = useRef(false);
  useEffect(() => {
    if (!hydrated || ran.current) return;
    ran.current = true;
    void check();
  }, [hydrated, check]);
  return { check, checking, checkedAt };
}

/** Open game-line combos, graded from Kalshi's final scores. */
async function gradeGames(bets: LedgerBet[], update: Update) {
  const open = bets.filter((b) => b.result === "open" && b.gameLegs?.length);
  const now = Date.now();
  const byLeague = new Map<string, Set<string>>();
  for (const b of open)
    for (const [i, g] of (b.gameLegs ?? []).entries()) {
      if (b.legs?.[i]?.result !== "open") continue;
      const t = Date.parse(g.startsAt ?? "");
      if (Number.isFinite(t) && now - t < GRADE_AFTER_MS) continue;
      byLeague.set(g.league, (byLeague.get(g.league) ?? new Set()).add(g.gameId));
    }
  if (byLeague.size === 0) return;
  const results = new Map<string, GameResult>();
  for (const [league, ids] of byLeague) {
    const qs = new URLSearchParams({ league, ids: [...ids].join(",") });
    const res = await fetch(`/api/games/results?${qs}`, { cache: "no-store" });
    if (!res.ok) continue;
    const body = (await res.json()) as { results?: GameResult[] };
    for (const r of body.results ?? []) results.set(r.id, r);
  }
  for (const b of open) {
    const patch = gradeGameBet(b, results);
    if (patch) update(b.id, patch);
  }
}

/** Open PrizePicks legs logged from the slip, graded from ESPN box scores. */
async function gradeProps(bets: LedgerBet[], update: Update) {
  const now = Date.now();
  const reqs: GradeRequest[] = [];
  for (const b of bets) {
    for (const { index, prop } of gradableLegs(b)) if (readyToGrade(prop, now)) reqs.push({ id: legGradeId(b.id, index), ...prop });
  }
  if (!reqs.length) return;
  const { outcomes } = await requestGrades(reqs);
  const grades = new Map(outcomes.map((o) => [o.id, { result: o.result, actual: o.actual }]));
  for (const b of bets) {
    const patch = applyLegGrades(b, grades);
    if (patch) update(b.id, patch);
  }
}

/** Grades the ledger's open bets (free): when the page opens, and whenever it's asked to. */
export function useLedgerGraders(bets: LedgerBet[], update: Update, hydrated: boolean) {
  const latest = useRef(bets);
  useEffect(() => {
    latest.current = bets;
  }, [bets]);
  const games = useChecks(
    hydrated,
    useCallback(() => gradeGames(latest.current, update), [update]),
  );
  const props = useChecks(
    hydrated,
    useCallback(() => gradeProps(latest.current, update), [update]),
  );
  return {
    checkAll: () => {
      void games.check();
      void props.check();
    },
    checking: games.checking || props.checking,
    checkedAt: Math.max(games.checkedAt ?? 0, props.checkedAt ?? 0) || null,
    /** Bets still waiting on a result, by where it comes from. */
    waitingGames: bets.filter((b) => b.result === "open" && b.gameLegs?.length).length,
    waitingProps: bets.filter((b) => gradableLegs(b).length > 0).length,
  };
}
