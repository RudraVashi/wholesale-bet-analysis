"use client";

import { useMemo } from "react";
import { useDeskLines } from "@/lib/client/desk-lines";
import { usePickOfDay } from "@/lib/client/pick-of-day";
import { useTonight } from "@/lib/client/tonight";
import { closestWords, goodPicks, goodWords } from "@/lib/good-picks";
import { eveningScore, eveningWords, judgeAll, stillEarly } from "@/lib/plain";

/** The day's good picks and what there is to say about them. Both versions of the page start here, and neither spends anything. */
export function useGoodPicks() {
  const desk = useDeskLines();
  const { payouts, candidates, bars, now, cheat, lines } = desk;
  const { shown, byKey, history } = usePickOfDay({
    cheat: cheat.data,
    cheatLoading: cheat.loading,
    payouts,
    candidates,
    boardsReady: lines.boardsReady,
    availability: lines.availability,
    now,
  });
  const { call, inEntry } = useTonight(desk);
  const pregame = cheat.data?.pregame;
  const { records } = history;
  const judged = useMemo(() => judgeAll(candidates, bars, now), [candidates, bars, now]);
  const list = useMemo(() => goodPicks({ judged, inEntry, pregame, records, shown, bars, now }), [judged, inEntry, pregame, records, shown, bars, now]);
  return {
    desk,
    call,
    inEntry,
    list,
    words: goodWords(list, call, bars, { early: stillEarly(pregame, now), nextLookAt: pregame?.nextLookAt }),
    /** What the check before games is doing. */
    next: pregame ? eveningWords(pregame, now, call.entry != null || call.kind === "hold") : null,
    /** The closest to a pick of the day, when there's none. */
    closest: closestWords(shown, shown ? byKey.get(shown.key) : undefined, bars, now),
    /** How the check's good picks have done, every night together. */
    record: pregame ? eveningScore(pregame) : null,
  };
}
