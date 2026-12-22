"use client";

import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { ProofCard } from "@/components/proof/proof-card";
import { Heading, Panel } from "@/components/simple/parts";
import { Button, buttonVariants } from "@/components/ui/button";
import { ResultBadge } from "@/components/ui/result-badge";
import { useLedger, usePickHistory, useStatus } from "@/lib/client/desk";
import { useLedgerGraders } from "@/lib/client/ledger-graders";
import { useView } from "@/lib/client/view";
import { dayLabel, money, signedMoney, timeOfDay } from "@/lib/format";
import { realizedProfit, settledResult, summarize, type BetResult, type LedgerBet } from "@/lib/ledger";
import { kindOf, trackRecord } from "@/lib/pick";
import { entryTitle, plainPick, resultWords, scoreWords } from "@/lib/plain";
import { findEntry } from "@/lib/pricing/pickem";
import { bookLabel, type PayoutTable } from "@/lib/types";
import { cn } from "@/lib/utils";

/** How many of the desk's daily picks to list. */
const RECENT = 7;

/** Your bets in plain words: up or down, what's still in play, and how the desk's own picks have done. */
export function SimpleResults() {
  const { bets, update, hydrated } = useLedger();
  const { payouts } = useStatus();
  const { records, hydrated: picksReady } = usePickHistory();
  const { setView } = useView();
  const grader = useLedgerGraders(bets, update, hydrated);
  if (!hydrated) return null;

  const s = summarize(bets, payouts);
  const count = (r: BetResult) => bets.filter((b) => settledResult(b, payouts) === r && realizedProfit(b, payouts) != null).length;
  const { title, why } = resultWords(s, count("won"), count("lost"));
  const waiting = grader.waitingGames + grader.waitingProps;
  const daily = [...records].sort((a, b) => b.day.localeCompare(a.day) || b.lockedAt.localeCompare(a.lockedAt));
  const of = (kind: "pick" | "lean") => trackRecord(records.filter((r) => kindOf(r) === kind));

  return (
    <div className="mx-auto grid max-w-[1120px] gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-6">
        <Panel aria-labelledby="results-answer" className="px-4 py-5 sm:px-6">
          <h1 id="results-answer" className="text-[28px] font-semibold leading-tight text-[var(--fg)]">
            {title}
          </h1>
          <p className="mt-1.5 max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">{why}</p>
          {bets.length === 0 ? (
            <Link href="/slip" className={buttonVariants({ className: "mt-4 h-10" })}>
              Go to my slip
            </Link>
          ) : null}
          {waiting ? (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[var(--fg-dim)]">
              {grader.checkedAt ? <span>Checked for results at {timeOfDay(new Date(grader.checkedAt).toISOString())}</span> : null}
              <Button variant="ghost" size="sm" className="-ml-2 h-9 px-2 text-[13px]" disabled={grader.checking} onClick={grader.checkAll}>
                <RefreshCw size={14} className={grader.checking ? "animate-spin" : undefined} aria-hidden /> Check again (free)
              </Button>
            </div>
          ) : null}
        </Panel>

        {bets.length ? (
          <section aria-labelledby="your-bets" className="space-y-3">
            <Heading
              note={
                <Button variant="ghost" size="sm" className="-mr-2 h-9 px-2 text-[13px]" onClick={() => setView("analysis")}>
                  Fix or remove one in Analysis
                </Button>
              }
            >
              <span id="your-bets">Your bets</span>
            </Heading>
            <ul className="space-y-2.5">
              {bets.map((b) => (
                <BetCard key={b.id} bet={b} payouts={payouts} />
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      <aside className="space-y-4" aria-label="How the desk is doing">
        <ProofCard />
        <Panel className="px-4 py-4" aria-labelledby="desk-picks">
          <h2 id="desk-picks" className="text-[16px] font-semibold text-[var(--fg)]">
            The desk&apos;s daily pick
          </h2>
          <p className="mt-1 text-[14px] leading-relaxed text-[var(--fg-muted)]">{scoreWords(of("pick"), of("lean"))}</p>
          {picksReady && daily.length ? (
            <ul className="mt-3 divide-y divide-[var(--grid)] border-t border-[var(--grid)]">
              {daily.slice(0, RECENT).map((r) => (
                <li key={r.id} className="flex items-start justify-between gap-3 py-2.5 text-[14px] leading-snug">
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--fg)]">{r.player}</div>
                    <div className="text-[var(--fg-muted)]">{plainPick(r)}</div>
                    <div className="text-[13px] text-[var(--fg-dim)]">
                      {dayLabel(r.startsAt)}, {kindOf(r) === "pick" ? "good enough to play" : "closest, not a play"}
                    </div>
                  </div>
                  <ResultBadge result={r.result} actual={r.actual} title={r.gradeNote} className="text-[13px]" />
                </li>
              ))}
            </ul>
          ) : null}
        </Panel>
      </aside>
    </div>
  );
}

const WORD: Record<BetResult, string> = { won: "Won", lost: "Lost", push: "Paid back", void: "Paid back", open: "Waiting" };

function BetCard({ bet: b, payouts }: { bet: LedgerBet; payouts: PayoutTable }) {
  const result = settledResult(b, payouts);
  const profit = realizedProfit(b, payouts);
  const entry = b.entryKey ? findEntry(payouts, b.entryKey) : undefined;
  const where = b.venue === "prizepicks" ? "PrizePicks" : b.venue === "other" || b.venue === "game-lines" ? null : bookLabel(b.venue);
  return (
    <li className="rounded-xl bg-[var(--panel)] px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[16px] font-medium leading-snug text-[var(--fg)]">{entry ? entryTitle(entry) : b.label}</div>
          <div className="text-[13px] text-[var(--fg-dim)]">{[dayLabel(b.placedAt), where, money(b.stake)].filter(Boolean).join(", ")}</div>
        </div>
        <div className="shrink-0 text-right">
          <div className={cn("text-[15px] font-medium", result === "won" ? "text-[var(--good-text)]" : result === "lost" ? "text-[var(--neg)]" : "text-[var(--fg-muted)]")}>{WORD[result]}</div>
          {profit != null && profit !== 0 ? <div className="text-[15px] tabular-nums text-[var(--fg)]">{signedMoney(profit)}</div> : null}
        </div>
      </div>
      {b.legs?.length ? (
        <ul className="mt-2.5 space-y-1.5 border-t border-[var(--grid)] pt-2.5">
          {b.legs.map((l, i) => (
            <li key={i} className="flex items-baseline justify-between gap-3 text-[14px]">
              <span className="min-w-0 text-[var(--fg-muted)]">
                {l.prop ? (
                  <>
                    <span className="text-[var(--fg)]">{l.prop.player}</span>, {plainPick(l.prop)}
                  </>
                ) : (
                  l.label
                )}
              </span>
              <ResultBadge result={l.result} actual={l.actual} className="text-[13px]" />
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
