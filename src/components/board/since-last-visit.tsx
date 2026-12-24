"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo } from "react";
import { Note } from "@/components/simple/parts";
import { ResultBadge } from "@/components/ui/result-badge";
import { useLedger, usePickHistory, useSlip, useStatus } from "@/lib/client/desk";
import { GRADES_KEY, NO_GRADES, useLegGrades, type Grades } from "@/lib/client/grade";
import { useStored } from "@/lib/client/store";
import { signedMoney, stamp } from "@/lib/format";
import { plainPick } from "@/lib/plain";
import { recapSince, snapshotOf, type VisitSnapshot } from "@/lib/recap";
import { cn } from "@/lib/utils";

/** This device's last look at the Board. Not synced: each device has its own "last visit". */
export const VISIT_KEY = "desk.visit.v1";

/** What settled while you were away: Pick of the Day, ledger bets and slip legs. */
export function SinceLastVisit({ now, plain = false }: { now: number; /** Say it in the Simple view's words. */ plain?: boolean }) {
  const ledger = useLedger();
  const picks = usePickHistory();
  const { payouts } = useStatus();
  const slip = useSlip();
  const [grades, , gradesReady] = useStored<Grades>(GRADES_KEY, NO_GRADES);
  const [snap, setSnap, snapReady] = useStored<VisitSnapshot | null>(VISIT_KEY, null);
  const ready = ledger.hydrated && picks.hydrated && slip.hydrated && gradesReady && snapReady && now > 0;

  // Slip legs grade here too, so a finished slip shows up without opening it (free, ESPN).
  const reqs = useMemo(
    () => slip.legs.map((l) => ({ id: l.id, league: l.league, player: l.player, team: l.team, opponent: l.opponent, stat: l.stat, line: l.line, side: l.side, startsAt: l.startsAt })),
    [slip.legs],
  );
  useLegGrades(reqs, now);

  const recap = useMemo(() => {
    if (!ready) return null;
    const onSlip = new Set(slip.legs.map((l) => l.id));
    const slipGrades = Object.entries(grades)
      .filter(([id]) => onSlip.has(id))
      .map(([, g]) => g);
    return recapSince(snap, ledger.bets, picks.records, payouts, slipGrades);
  }, [ready, snap, ledger.bets, picks.records, payouts, grades, slip.legs]);

  const markSeen = useCallback(
    () => setSnap(snapshotOf(ledger.bets, picks.records, payouts, Date.now())),
    [setSnap, ledger.bets, picks.records, payouts],
  );

  // The first visit starts the record quietly.
  useEffect(() => {
    if (ready && !snap) markSeen();
  }, [ready, snap, markSeen]);

  // Leaving the tab counts as having seen it.
  useEffect(() => {
    if (!ready) return;
    const onHide = () => {
      if (document.visibilityState === "hidden") markSeen();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", markSeen);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", markSeen);
    };
  }, [ready, markSeen]);

  if (!recap) return null;
  const { picks: done, bets, profit, slip: s } = recap;
  const won = bets.filter((b) => b.result === "won").length;
  const lost = bets.filter((b) => b.result === "lost").length;

  return (
    <Note title="Since you were last here" onClose={markSeen}>
      <p className="text-[14px] text-[var(--fg-dim)]">{stamp(recap.since)}</p>
      <ul className="mt-2 space-y-2 text-[15px] leading-[21px]">
        {bets.length ? (
          <li className="flex flex-wrap items-center gap-x-2">
            <span className="text-[var(--fg-muted)]">{plain ? (bets.length === 1 ? "Your entry:" : "Your entries:") : "Ledger:"}</span>
            <span>{plain && bets.length === 1 ? (won ? "it won" : lost ? "it lost" : "paid back") : `${bets.length} finished, ${won} won, ${lost} lost`}</span>
            <span className={cn("num font-medium", profit > 0 ? "text-[var(--good-text)]" : profit < 0 ? "text-[var(--neg)]" : "")}>{signedMoney(profit)}</span>
            <Link className="link" href="/ledger">
              {plain ? "See your results" : "Open ledger"}
            </Link>
          </li>
        ) : null}
        {s.graded ? (
          <li className="flex flex-wrap items-center gap-x-2">
            <span className="text-[var(--fg-muted)]">{plain ? "Your slip:" : "Slip:"}</span>
            <span>
              {s.graded} {plain ? "pick" : "leg"}{s.graded === 1 ? "" : "s"} finished: {s.hits} hit, {s.misses} missed
              {s.graded - s.hits - s.misses ? `, ${s.graded - s.hits - s.misses} ${plain ? "didn't count" : "void or push"}` : ""}
            </span>
            <Link className="link" href="/slip">
              See how the entry did
            </Link>
          </li>
        ) : null}
        {plain && done.length ? (
          <li>
            <span className="text-[var(--fg-muted)]">The desk&apos;s daily pick{done.length === 1 ? "" : "s"}:</span>
            {done.map((p) => (
              <span key={p.id} className="flex items-baseline justify-between gap-3">
                {p.player}
                <ResultBadge plain result={p.result} actual={p.actual} title={plainPick(p)} className="shrink-0" />
              </span>
            ))}
          </li>
        ) : (
          done.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-2">
              <span className="text-[var(--fg-muted)]">Pick of the Day:</span>
              <span>{p.label}</span>
              <ResultBadge result={p.result} actual={p.actual} />
            </li>
          ))
        )}
      </ul>
    </Note>
  );
}
