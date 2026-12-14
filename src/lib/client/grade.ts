"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readyToGrade, type GradeOutcome, type GradeRequest } from "@/lib/grade";
import type { PickRecord } from "@/lib/pick";

/** Automatic checks run at most this often; "Check results" runs one now. */
const AUTO_EVERY = 10 * 60_000;
// Shared across remounts, so switching pages doesn't re-ask ESPN every time.
let lastAuto = 0;

export interface GradeCheck {
  at: string;
  graded: number;
  waiting: number;
  failed: boolean;
}

const toRequest = (r: PickRecord): GradeRequest => ({
  id: r.id,
  league: r.league,
  player: r.player,
  team: r.team,
  opponent: r.opponent,
  stat: r.stat,
  line: r.line,
  side: r.side,
  startsAt: r.startsAt,
});

/**
 * Grades open Pick of the Day records from ESPN box scores once their games
 * are over: on load, then every 10 minutes while the page is open. Records
 * graded by hand are left alone.
 */
export function useAutoGrade(records: PickRecord[], hydrated: boolean, now: number, apply: (o: GradeOutcome[]) => void) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [check, setCheck] = useState<GradeCheck | null>(null);
  const [running, setRunning] = useState(false);
  /** Records auto-grading can't do (league, stat or name it can't match): grade those by hand. */
  const skip = useRef(new Set<string>());

  const due = useMemo(
    () => records.filter((r) => r.result === "open" && r.gradedBy !== "hand" && readyToGrade(r, now)),
    [records, now],
  );

  const run = useCallback(
    async (list: PickRecord[]) => {
      if (!list.length) return;
      setRunning(true);
      try {
        const res = await fetch("/api/grade", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ picks: list.slice(0, 60).map(toRequest) }),
        });
        const body = (await res.json()) as { checkedAt?: string; outcomes?: GradeOutcome[] };
        if (!res.ok || !body.outcomes) throw new Error("grade failed");
        const outcomes = body.outcomes;
        apply(outcomes);
        for (const o of outcomes) if (o.result == null && !o.retry) skip.current.add(o.id);
        setNotes((prev) => ({ ...prev, ...Object.fromEntries(outcomes.filter((o) => o.result == null).map((o) => [o.id, o.note])) }));
        setCheck({
          at: body.checkedAt ?? new Date().toISOString(),
          graded: outcomes.filter((o) => o.result != null).length,
          waiting: outcomes.filter((o) => o.result == null).length,
          failed: false,
        });
      } catch {
        setCheck({ at: new Date().toISOString(), graded: 0, waiting: list.length, failed: true });
      } finally {
        setRunning(false);
      }
    },
    [apply],
  );

  useEffect(() => {
    if (!hydrated || running) return;
    const list = due.filter((r) => !skip.current.has(r.id));
    if (!list.length || Date.now() - lastAuto < AUTO_EVERY) return;
    lastAuto = Date.now();
    void run(list);
  }, [hydrated, due, run, running]);

  const checkNow = useCallback(() => {
    lastAuto = Date.now();
    void run(due);
  }, [due, run]);

  return { due: due.length, notes, check, running, checkNow };
}
