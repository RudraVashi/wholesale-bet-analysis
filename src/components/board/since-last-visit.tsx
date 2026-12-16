"use client";

import { History } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { ResultBadge } from "@/components/ui/result-badge";
import { useLedger, usePickHistory, useSlip, useStatus } from "@/lib/client/desk";
import { GRADES_KEY, NO_GRADES, useLegGrades, type Grades } from "@/lib/client/grade";
import { useStored } from "@/lib/client/store";
import { signedMoney, stamp } from "@/lib/format";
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

  return (
    <section className="rounded-xl bg-[var(--panel)] px-4 py-3" aria-label="Since your last visit">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[15px] font-medium">
          <History size={14} className="text-[var(--fg-dim)]" aria-hidden /> Since you were last here
          <span className="font-normal text-[var(--fg-dim)]">({stamp(recap.since)})</span>
        </h2>
        <Button size="sm" variant="ghost" onClick={markSeen}>
          Got it
        </Button>
      </div>
      <ul className="space-y-1.5 text-[14px]">
        {done.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-2">
            <span className="text-[var(--fg-muted)]">{plain ? "The desk's pick:" : "Pick of the Day:"}</span>
            <span>{p.label}</span>
            <ResultBadge result={p.result} actual={p.actual} />
          </li>
        ))}
        {bets.length ? (
          <li className="flex flex-wrap items-center gap-x-2">
            <span className="text-[var(--fg-muted)]">{plain ? "Your bets:" : "Ledger:"}</span>
            <span>
              {bets.length} bet{bets.length === 1 ? "" : "s"} settled ({bets.filter((b) => b.result === "won").length} won,{" "}
              {bets.filter((b) => b.result === "lost").length} lost)
            </span>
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
      </ul>
    </section>
  );
}
