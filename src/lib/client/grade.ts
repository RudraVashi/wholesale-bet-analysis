"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStored } from "@/lib/client/store";
import { readyToGrade, type GradeOutcome, type GradeRequest } from "@/lib/grade";
import type { PickRecord, PickResult } from "@/lib/pick";

/** Grades picks from ESPN box scores on the server (free). Throws when the server can't. */
export async function requestGrades(list: GradeRequest[]): Promise<{ checkedAt: string; outcomes: GradeOutcome[] }> {
  const res = await fetch("/api/grade", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ picks: list.slice(0, 60) }),
  });
  const body = (await res.json()) as { checkedAt?: string; outcomes?: GradeOutcome[] };
  if (!res.ok || !body.outcomes) throw new Error("grade failed");
  return { checkedAt: body.checkedAt ?? new Date().toISOString(), outcomes: body.outcomes };
}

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
        const body = await requestGrades(list.map(toRequest));
        const outcomes = body.outcomes;
        apply(outcomes);
        for (const o of outcomes) if (o.result == null && !o.retry) skip.current.add(o.id);
        setNotes((prev) => ({ ...prev, ...Object.fromEntries(outcomes.filter((o) => o.result == null).map((o) => [o.id, o.note])) }));
        setCheck({
          at: body.checkedAt,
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

// ---------------------------------------------------------------------------
// Any picks (slip legs, ledger legs): results kept on this device, keyed by id.

export interface LegGrade {
  result: Exclude<PickResult, "open">;
  actual: number | null;
  note: string;
  at: string;
}
export type Grades = Record<string, LegGrade>;
export const GRADES_KEY = "desk.grades.v1";
export const NO_GRADES: Grades = {};
/** Results are kept this long; the slip and ledger keep their own copies. */
const KEEP_GRADES_MS = 45 * 86_400_000;
let lastLegAuto = 0;

function prune(g: Grades, now: number): Grades {
  const out: Grades = {};
  for (const [id, v] of Object.entries(g)) if (now - Date.parse(v.at) < KEEP_GRADES_MS) out[id] = v;
  return out;
}

/**
 * Grades picks from ESPN box scores once their games are over: on load, then
 * every 10 minutes while the page is open, and on demand. Final results are
 * saved on this device, so a finished slip shows its results straight away.
 */
export function useLegGrades(reqs: GradeRequest[], now: number) {
  const [grades, setGrades, hydrated] = useStored<Grades>(GRADES_KEY, NO_GRADES);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [check, setCheck] = useState<GradeCheck | null>(null);
  const [running, setRunning] = useState(false);
  const skip = useRef(new Set<string>());

  const due = useMemo(() => reqs.filter((r) => !grades[r.id] && readyToGrade(r, now)), [reqs, grades, now]);

  const run = useCallback(
    async (list: GradeRequest[]) => {
      if (!list.length) return;
      setRunning(true);
      try {
        const { checkedAt, outcomes } = await requestGrades(list);
        const final = outcomes.filter((o): o is GradeOutcome & { result: LegGrade["result"] } => o.result != null);
        if (final.length) {
          setGrades((prev) =>
            prune(
              { ...prev, ...Object.fromEntries(final.map((o) => [o.id, { result: o.result, actual: o.actual, note: o.note, at: checkedAt }])) },
              Date.now(),
            ),
          );
        }
        for (const o of outcomes) if (o.result == null && !o.retry) skip.current.add(o.id);
        setNotes((prev) => ({ ...prev, ...Object.fromEntries(outcomes.filter((o) => o.result == null).map((o) => [o.id, o.note])) }));
        setCheck({ at: checkedAt, graded: final.length, waiting: outcomes.length - final.length, failed: false });
      } catch {
        setCheck({ at: new Date().toISOString(), graded: 0, waiting: list.length, failed: true });
      } finally {
        setRunning(false);
      }
    },
    [setGrades],
  );

  useEffect(() => {
    if (!hydrated || running) return;
    const list = due.filter((r) => !skip.current.has(r.id));
    if (!list.length || Date.now() - lastLegAuto < AUTO_EVERY) return;
    lastLegAuto = Date.now();
    void run(list);
  }, [hydrated, due, run, running]);

  const checkNow = useCallback(() => {
    lastLegAuto = Date.now();
    void run(due);
  }, [due, run]);

  return { grades, notes, due: due.length, check, running, checkNow, hydrated };
}
