"use client";

import { useEffect, useMemo, useState } from "react";
import { withAvailability } from "@/lib/availability";
import { sheetLine, type BoardLine } from "@/lib/board-games";
import { useAvailability, type AvailabilityState } from "@/lib/client/availability";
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
 * board page and loaded game time plus the free cheat sheet, one entry per prop and side (see mergeCandidates),
 * each with what the injury report says about its player. Reading saved boards and the report spends nothing.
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

  const leaguesKey = cachedLeagues ? [...cachedLeagues].sort().join(",") : null;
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
  }, [leaguesKey, boardVersion]);
  const boardsReady = saved != null && saved.leagues === leaguesKey;

  const { merged, rows } = useMemo(() => {
    const rows = new Map<string, BoardLine>();
    // A line PrizePicks moved can keep its id: the copy seen last is the one that's up.
    const keep = (l: BoardLine) => {
      const prev = rows.get(l.row.id);
      if (!prev || (l.row.observedAt ?? "") >= (prev.row.observedAt ?? "")) rows.set(l.row.id, l);
    };
    if (!now) return { merged: [], rows };
    const sheets = cheat?.sheets ?? [];
    const index = cheatIndex(sheets);
    for (const s of sheets) for (const r of s.rows) keep(sheetLine(r, s, null, now));
    const price = (list: PropRow[], source: "compare" | "slot") =>
      list.map((r) => {
        const p = priceRow(r, settings, payouts, now);
        keep({ ...p, source });
        return p;
      });
    const fromBoards = (saved?.boards ?? []).flatMap((b) => [
      candidatesFromBoard(price(b.rows, "compare"), b.health?.pricesAsOf ?? null, index),
      // Game times loaded by start time: priced only by the extra books.
      candidatesFromBoard(price((b.slots ?? []).flatMap((s) => s.rows), "slot"), null, index),
    ]);
    return { merged: mergeCandidates([...fromBoards, ...sheets.map(candidatesFromCheatSheet)]), rows };
  }, [saved, cheat, settings, payouts, now]);
  const { find } = availability;
  const candidates = useMemo(() => withAvailability(merged, find), [merged, find]);

  return { candidates, boardsReady, rows, availability };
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
