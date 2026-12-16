"use client";

import { useEffect, useMemo, useState } from "react";
import { readBoard, type SlipLeg } from "@/lib/client/desk";
import {
  candidatesFromBoard,
  candidatesFromCheatSheet,
  cheatIndex,
  mergeCandidates,
  type PickCandidate,
} from "@/lib/pick";
import { priceRow } from "@/lib/pricing/price-row";
import type { DeskSettings } from "@/lib/settings";
import type { BoardPayload, CheatSheetPayload, PayoutTable, PropRow } from "@/lib/types";

/**
 * Every priced PrizePicks line the desk knows about, across sports: each saved
 * board page and loaded game time plus the free cheat sheet, one entry per prop and side (see mergeCandidates).
 * Reading saved boards spends nothing.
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
  cachedLeagues: string[];
  /** Changes whenever the visible board is refreshed, so saved boards are re-read. */
  boardVersion: string | null;
  now: number;
}): { candidates: PickCandidate[]; boardsReady: boolean } {
  const [boards, setBoards] = useState<BoardPayload[]>([]);
  const [boardsReady, setBoardsReady] = useState(false);

  const leaguesKey = [...cachedLeagues].sort().join(",");
  useEffect(() => {
    let cancelled = false;
    const leagues = leaguesKey.split(",").filter(Boolean);
    Promise.all(leagues.map((l) => readBoard(l))).then((b) => {
      if (!cancelled) {
        setBoards(b);
        setBoardsReady(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [leaguesKey, boardVersion]);

  const candidates = useMemo(() => {
    if (!now) return [];
    const sheets = cheat?.sheets ?? [];
    const index = cheatIndex(sheets);
    const price = (rows: PropRow[]) => rows.map((r) => priceRow(r, settings, payouts, now));
    const fromBoards = boards.flatMap((b) => [
      candidatesFromBoard(price(b.rows), b.health?.pricesAsOf ?? null, index),
      // Game times loaded by start time: priced only by the extra books.
      candidatesFromBoard(price((b.slots ?? []).flatMap((s) => s.rows)), null, index),
    ]);
    return mergeCandidates([...fromBoards, ...sheets.map(candidatesFromCheatSheet)]);
  }, [boards, cheat, settings, payouts, now]);

  return { candidates, boardsReady };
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
