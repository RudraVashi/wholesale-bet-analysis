"use client";

import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { useWide } from "@/components/layout/head-slot";
import { ProofCard } from "@/components/proof/proof-card";
import { Columns, Fold, Heading, Headline, Panel, Segments } from "@/components/simple/parts";
import { PickWords } from "@/components/simple/pick-row";
import { Button, buttonVariants } from "@/components/ui/button";
import { ResultBadge } from "@/components/ui/result-badge";
import { UndoBar, type Undoable } from "@/components/ui/undo-bar";
import { venueName } from "@/lib/apps";
import { useLedger, usePickHistory, useStatus } from "@/lib/client/desk";
import { useLedgerGraders } from "@/lib/client/ledger-graders";
import { useView } from "@/lib/client/view";
import { dayLabel, money, signedMoney, timeOfDay } from "@/lib/format";
import { needsMarking, realizedProfit, settledResult, summarize, type BetResult, type LedgerBet, type LedgerLeg, type LegResult } from "@/lib/ledger";
import { kindOf, trackRecord } from "@/lib/pick";
import { entryTitle, resultWords, scoreWords } from "@/lib/plain";
import { findEntry } from "@/lib/pricing/pickem";
import type { PayoutTable } from "@/lib/types";
import { cn } from "@/lib/utils";

/** How many of the desk's daily picks to list. */
const RECENT = 7;

/** What you've played, in plain words: up or down, what's still in play, and how the desk's own picks have done. */
export function SimpleResults() {
  const { bets, update, remove, putBack, hydrated } = useLedger();
  const { payouts } = useStatus();
  const { records, hydrated: picksReady } = usePickHistory();
  const { setView } = useView();
  const wide = useWide();
  const grader = useLedgerGraders(bets, update, hydrated);
  const [change, setChange] = useState<Undoable | null>(null);
  const forget = useCallback(() => setChange(null), []);
  if (!hydrated) return null;

  const s = summarize(bets, payouts);
  const count = (r: BetResult) => bets.filter((b) => settledResult(b, payouts) === r && realizedProfit(b, payouts) != null).length;
  const { title, why } = resultWords(s, count("won"), count("lost"));
  const waiting = grader.waitingGames + grader.waitingProps;
  const daily = [...records].sort((a, b) => b.day.localeCompare(a.day) || b.lockedAt.localeCompare(a.lockedAt));
  const of = (kind: "pick" | "lean") => trackRecord(records.filter((r) => kindOf(r) === kind));
  const open = bets.filter((b) => settledResult(b, payouts) === "open");
  const done = bets.filter((b) => !open.includes(b));

  const takeOut = (b: LedgerBet) => {
    const at = bets.indexOf(b);
    remove(b.id);
    setChange({ text: "Taken out of your results.", undo: () => putBack(b, at) });
  };
  const mark = (b: LedgerBet, leg: number, result: LegResult) => {
    const { legs } = b;
    update(b.id, { legs: legs!.map((l, i) => (i === leg ? { ...l, result } : l)) });
    setChange({ text: `Marked: ${MARKS.find((m) => m.value === result)!.text.toLowerCase()}.`, undo: () => update(b.id, { legs }) });
  };
  const list = (title: string, of: LedgerBet[]) =>
    of.length ? (
      <section aria-label={title} className="space-y-3">
        <Heading>{title}</Heading>
        <ul className="space-y-3">
          {of.map((b) => (
            <Played key={b.id} bet={b} payouts={payouts} onMark={(leg, r) => mark(b, leg, r)} onRemove={() => takeOut(b)} />
          ))}
        </ul>
      </section>
    ) : null;

  return (
    <>
      <Columns
        head={
          <div>
            <Headline title={title}>{why}</Headline>
            {bets.length === 0 ? (
              <Link href="/" className={buttonVariants({ size: "big", className: "mt-5 w-full sm:w-auto" })}>
                See today&apos;s picks
              </Link>
            ) : null}
            {waiting ? (
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-[var(--fg-dim)]">
                {grader.checkedAt ? <span>Checked for results at {timeOfDay(new Date(grader.checkedAt).toISOString())}</span> : null}
                <Button variant="ghost" size="sm" className="-ml-2 h-11 px-2 text-[14px]" disabled={grader.checking} onClick={grader.checkAll}>
                  <RefreshCw size={15} className={grader.checking ? "animate-spin" : undefined} aria-hidden /> Check again (free)
                </Button>
              </div>
            ) : null}
          </div>
        }
        aside={
          <div className="space-y-6">
            <ProofCard />
            <Fold title="The desk's daily pick" open={wide} className="border-b">
              <p className="max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">{scoreWords(of("pick"), of("lean"))}</p>
              {picksReady && daily.length ? (
                <ul className="mt-3 divide-y divide-[var(--grid)] border-t border-[var(--grid)]">
                  {daily.slice(0, RECENT).map((r) => (
                    <li key={r.id} className="py-3 text-[15px] leading-[21px]">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-[16px] font-bold">{r.player}</span>
                        <ResultBadge plain result={r.result} actual={r.actual} title={r.gradeNote} className="shrink-0 text-[14px]" />
                      </div>
                      <PickWords pick={r} className="block text-[var(--fg-muted)]" />
                      <div className="text-[14px] text-[var(--fg-dim)]">
                        {dayLabel(r.startsAt)}, {kindOf(r) === "pick" ? "good enough to play" : "closest, not a play"}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
            </Fold>
          </div>
        }
      >
        {bets.length ? (
          <div className="space-y-6">
            {list("Still in play", open)}
            {list(open.length ? "Finished" : "What you played", done)}
            <p className="text-[14px] leading-5 text-[var(--fg-dim)]">
              Paid something else than it says here?{" "}
              <button type="button" className="link inline-flex min-h-8 items-center" onClick={() => setView("analysis")}>
                Change it in Analysis
              </button>
            </p>
          </div>
        ) : null}
      </Columns>
      {change ? <UndoBar change={change} onClose={forget} /> : null}
    </>
  );
}

const WORD: Record<BetResult, string> = { won: "Won", lost: "Lost", push: "Paid back", void: "Paid back", open: "Waiting" };
const COLOR: Partial<Record<BetResult, string>> = { won: "text-[var(--good-text)]", lost: "text-[var(--neg)]" };

const MARKS: { value: LegResult; text: string }[] = [
  { value: "hit", text: "Hit" },
  { value: "miss", text: "Missed" },
  { value: "void", text: "Didn't count" },
];

/** One entry: what came of it, and of each pick. */
function Played({ bet: b, payouts, onMark, onRemove }: { bet: LedgerBet; payouts: PayoutTable; onMark: (leg: number, r: LegResult) => void; onRemove: () => void }) {
  const result = settledResult(b, payouts);
  const profit = realizedProfit(b, payouts);
  const entry = b.entryKey ? findEntry(payouts, b.entryKey) : undefined;
  return (
    <Panel className="px-[18px] pb-1.5 pt-4 lg:px-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[17px] font-bold leading-6">{entry ? entryTitle(entry) : b.label}</div>
          <div className="text-[14px] leading-5 text-[var(--fg-dim)]">{[dayLabel(b.placedAt), venueName(b.venue), money(b.stake, Number.isInteger(b.stake) ? 0 : 2)].filter(Boolean).join(", ")}</div>
        </div>
        <div className="shrink-0 text-right">
          <div className={cn("text-[15px] font-bold leading-6", COLOR[result] ?? "text-[var(--fg-muted)]")}>{WORD[result]}</div>
          {profit != null && profit !== 0 ? <div className={cn("big num text-[22px] leading-6", COLOR[result])}>{signedMoney(profit)}</div> : null}
        </div>
      </div>
      {b.legs?.length ? (
        <ul className="mt-3 divide-y divide-[var(--grid)] border-t border-[var(--grid)]">
          {b.legs.map((l, i) => (
            <Leg key={i} leg={l} mark={needsMarking(b, i)} onMark={(r) => onMark(i, r)} />
          ))}
        </ul>
      ) : null}
      <div className="border-t border-[var(--grid)] text-right">
        <button type="button" className="-mr-2 h-11 px-2 text-[14px] text-[var(--fg-dim)] hover:text-[var(--fg)]" onClick={onRemove}>
          Remove
        </button>
      </div>
    </Panel>
  );
}

/** `mark`: the desk can't look this one up, so you say how it did. */
function Leg({ leg: l, mark, onMark }: { leg: LedgerLeg; mark: boolean; onMark: (r: LegResult) => void }) {
  return (
    <li className="py-3 text-[15px] leading-[21px]">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 text-[16px] font-bold">{l.prop?.player ?? l.label}</span>
        <ResultBadge plain result={l.result} actual={l.actual} className="shrink-0 text-[14px]" />
      </div>
      {l.prop ? <PickWords pick={l.prop} className="block text-[var(--fg-muted)]" /> : null}
      {mark ? (
        <div className="mt-2">
          <p className="mb-1.5 text-[14px] text-[var(--fg-muted)]">The desk can&apos;t look this one up. How did it do?</p>
          <Segments label={`How ${l.prop?.player ?? l.label} did`} options={MARKS} value={null} onChange={onMark} />
        </div>
      ) : null}
    </li>
  );
}
