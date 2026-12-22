"use client";

import { useEffect, useMemo, useState } from "react";
import { withAvailability } from "@/lib/availability";
import type { BoardLine } from "@/lib/board-games";
import { useAvailability, type AvailabilityState } from "@/lib/client/availability";
import { readBoard, useLedger, useSlip, type SlipLeg } from "@/lib/client/desk";
import { useRecent } from "@/lib/client/recent";
import { gatherLines } from "@/lib/gather";
import type { PickCandidate } from "@/lib/pick";
import type { DeskSettings } from "@/lib/settings";
import { picksOfYours, withSides, type Yours } from "@/lib/shown";
import type { BoardPayload, CheatSheetPayload, PayoutTable } from "@/lib/types";

/** The picks you're on: your slip, and the entries you saved that are still open. */
export function useYours(): Yours {
  const [{ legs }, { bets }] = [useSlip(), useLedger()];
  return useMemo(() => picksOfYours(legs, bets), [legs, bets]);
}

/**
 * Every priced PrizePicks line the desk knows about, across sports (see gatherLines), each with what
 * the injury report says about its player, what the player did in their last games, and the side of it
 * you're on. Reading saved boards, the report and box scores spends nothing.
 */
export function usePickCandidates({
  cheat,
  settings,
  payouts,
  cachedLeagues,
  boardVersion,
  now,
}: {
  cheat: CheatSheetPayload | null;
  settings: DeskSettings;
  payouts: PayoutTable;
  /** Leagues with a saved board; null until that's known. */
  cachedLeagues: string[] | null;
  /** Changes whenever the visible board is refreshed, so saved boards are re-read. */
  boardVersion: string | null;
  now: number;
}): {
  candidates: PickCandidate[];
  boardsReady: boolean;
  /** Every line by its row id, goblins, demons and unpriced ones included. */
  rows: Map<string, BoardLine>;
  availability: AvailabilityState;
} {
  const [saved, setSaved] = useState<{ leagues: string; boards: BoardPayload[] } | null>(null);
  const availability = useAvailability();

  // The check before games may have loaded lines since the list of saved boards was read.
  const today = cheat?.pregame?.today;
  const bought = today?.pages ?? [];
  // Each look can leave newer numbers on them.
  const lookedAt = today?.lookedAt;
  const leaguesKey = cachedLeagues ? [...new Set([...cachedLeagues, ...bought.map((p) => p.league)])].sort().join(",") : null;
  useEffect(() => {
    if (leaguesKey == null) return;
    let cancelled = false;
    const leagues = leaguesKey.split(",").filter(Boolean);
    Promise.all(leagues.map((l) => readBoard(l))).then((boards) => {
      if (!cancelled) setSaved({ leagues: leaguesKey, boards });
    });
    return () => {
      cancelled = true;
    };
  }, [leaguesKey, boardVersion, lookedAt]);
  const boardsReady = saved != null && saved.leagues === leaguesKey;

  const gathered = useMemo(
    () => (now ? gatherLines({ sheets: cheat?.sheets ?? [], boards: saved?.boards ?? [], settings, payouts, now }) : { candidates: [], rows: new Map<string, BoardLine>() }),
    [saved, cheat, settings, payouts, now],
  );
  const { find } = availability;
  const recent = useRecent(gathered.candidates, now);
  const yours = useYours();
  const shown = cheat?.shown;
  const candidates = useMemo(
    () => withAvailability(withSides(gathered.candidates, shown, yours), find).map((c) => ({ ...c, recent: recent(c) })),
    [gathered, shown, yours, find, recent],
  );

  return { candidates, boardsReady, rows: gathered.rows, availability };
}

/** Slip legs from the cheat sheet have no board row; they're keyed by prop and side instead. */
export const SHEET_ROW = "sheet:";

export function candidateSlipLeg(c: PickCandidate): SlipLeg {
  const rowId = c.rowId ?? `${SHEET_ROW}${c.key}`;
  return {
    id: `${rowId}:${c.side}`,
    rowId,
    league: c.league,
    side: c.side,
    player: c.player,
    team: c.team,
    opponent: c.opponent,
    stat: c.stat,
    line: c.line,
    tier: "standard",
    fixtureId: null,
    startsAt: c.startsAt,
    fairAtAdd: c.fair,
    addedAt: new Date().toISOString(),
  };
}
