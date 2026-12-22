"use client";

import { CircleAlert, CircleCheck, Clock3, ExternalLink, Eye, Hand, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Did, PickWords, Standing } from "@/components/simple/pick-row";
import { AlertsLink, Panel, PricesAsOf } from "@/components/simple/parts";
import { ChanceMeter } from "@/components/simple/verdict";
import { Button, buttonVariants } from "@/components/ui/button";
import { candidateSlipLeg } from "@/lib/client/candidates";
import type { useSlip } from "@/lib/client/desk";
import type { useDeskLines } from "@/lib/client/desk-lines";
import { money, timeOfDay } from "@/lib/format";
import { countedOf, type ScoredPick } from "@/lib/pick";
import { atLeast, callWords, entryTitle, eveningWords, gameWords, lookAgain, lookAgainWords, marginFor, overTime, payWords, skipIf, stillEarly, times, togetherWords, wholeDollars, winWords, type Call, type CallKind } from "@/lib/plain";
import { sizeStake } from "@/lib/pricing/ev";
import { lineupLink } from "@/lib/readings";
import { cn } from "@/lib/utils";

const LOOK: Record<CallKind, { Icon: LucideIcon; color: string }> = {
  play: { Icon: CircleCheck, color: "var(--good)" },
  check: { Icon: CircleAlert, color: "var(--warn)" },
  hold: { Icon: Eye, color: "var(--accent)" },
  short: { Icon: Hand, color: "var(--accent)" },
  nothing: { Icon: Hand, color: "var(--fg-muted)" },
  wait: { Icon: Clock3, color: "var(--fg-muted)" },
  empty: { Icon: Clock3, color: "var(--fg-muted)" },
};

/** How many of the likeliest picks the card shows when there's no entry to play. */
const CLOSEST = 3;

/** The page in one card: what to play right now, or that nothing is worth it and why. */
export function AnswerCard({
  call,
  desk,
  slip,
  onFill,
  note,
}: {
  call: Call;
  desk: ReturnType<typeof useDeskLines>;
  slip: ReturnType<typeof useSlip>;
  /** Puts the entry on the slip, in place of what's there. */
  onFill: (picks: ScoredPick[]) => void;
  /** Something else worth playing, said right under the answer. */
  note?: React.ReactNode;
}) {
  const { bars, settings } = desk;
  const { Icon, color } = LOOK[call.kind];
  const evening = desk.cheat.data?.pregame;
  const { title, why } = callWords(call, bars, { early: stillEarly(evening, desk.now), nextLookAt: evening?.nextLookAt });
  const found = call.kind === "play" || call.kind === "check";
  const again = found ? null : lookAgain(desk.candidates, desk.now);
  const next = (evening && eveningWords(evening, desk.now, found || call.kind === "hold")) ?? (again && lookAgainWords(again));
  const entry = call.entry;
  const together = entry && togetherWords(entry, bars);
  const picks = entry?.legs.map((l) => l.c) ?? [];
  const closest = call.kind === "nothing" || call.kind === "short" ? call.closest.slice(0, CLOSEST) : [];
  const ids = picks.map((c) => candidateSlipLeg(c).id);
  const onSlip = picks.length > 0 && slip.legs.length === picks.length && ids.every((id) => slip.has(id));
  const link = lineupLink(picks);

  return (
    <Panel aria-labelledby="answer" className="px-4 py-5 sm:px-6">
      <div className="flex items-start gap-3.5">
        <Icon size={28} strokeWidth={2} className="mt-0.5 shrink-0" style={{ color }} aria-hidden />
        <div className="min-w-0">
          <h1 id="answer" className="text-balance text-[24px] font-semibold leading-tight text-[var(--fg)]">
            {title}
          </h1>
          <p className="mt-1.5 max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">{why}</p>
        </div>
      </div>
      {note}

      {entry?.result ? (
        <>
          <PickList picks={picks} className="mt-5" />
          {together ? <p className="mt-3 max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">{together}</p> : null}
          <dl className="mt-4 grid gap-x-5 gap-y-2.5 text-[15px] leading-relaxed sm:grid-cols-[auto_minmax(0,1fr)]">
            <Row term="Enter it as">
              A <span className="font-medium text-[var(--fg)]">{entryTitle(entry.entry)}</span>.{" "}
              {call.kind === "check"
                ? `Only play it if the app shows ${atLeast(call.needs!)} or more for ${picks.length === 2 ? "both" : `all ${picks.length}`} hitting (normal is ${times(call.normal!)}).`
                : `${payWords(entry.entry)} ${skipIf(entry.entry, entry.result.pAll, marginFor(picks.length, settings.minEv))}`}
            </Row>
            {call.old || !call.numbersAt ? null : (
              <Row term="Numbers">
                PrizePicks had them like this at {timeOfDay(call.numbersAt)}. If one is different in the app, skip the entry.
              </Row>
            )}
            <Row term="Chances">{winWords(entry.result)}</Row>
            {call.kind === "play" ? (
              <>
                <Row term="Worth it?">{overTime(entry.result.expectedReturn)}</Row>
                <Row term="How much">{suggest(sizeStake(entry.result.kelly, settings.bankroll, settings.kellyMultiplier, settings.maxEntryPct), settings.bankroll)}</Row>
              </>
            ) : null}
          </dl>
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
            {onSlip ? (
              <>
                <span className="text-[15px] text-[var(--fg-muted)]">These are on your slip.</span>
                <Link href="/slip" className={buttonVariants({ className: "h-10" })}>
                  Open my slip
                </Link>
              </>
            ) : (
              <Button className="h-10" onClick={() => onFill(picks)}>
                Put these on my slip
              </Button>
            )}
            {slip.legs.length > 0 && !onSlip ? <span className="text-[13px] text-[var(--fg-dim)]">This replaces the {slip.legs.length} on it now.</span> : null}
          </div>
          {link ? (
            <div className="mt-3">
              <a href={link.url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "secondary", className: "h-10" })}>
                <ExternalLink size={16} aria-hidden /> Open in PrizePicks
              </a>
              <p className="mt-1.5 max-w-[62ch] text-[13px] leading-relaxed text-[var(--fg-dim)]">
                Opens PrizePicks with {link.missing.length ? "some of these" : "these"} filled in. Nothing is entered until you do it there.
                {link.missing.length ? ` Add ${link.missing.map((c) => c.player).join(" and ")} by hand.` : ""}
              </p>
            </div>
          ) : null}
        </>
      ) : closest.length ? (
        <div className="mt-5">
          <h2 className="text-[14px] font-medium text-[var(--fg)]">{call.kind === "short" ? "The best so far" : "Closest to good enough"}</h2>
          <PickList picks={closest} need={bars.trio} className="mt-2" />
          <p className="mt-2 text-[13px] text-[var(--fg-dim)]">The bar has to reach the line for a pick to be good enough in a 3-pick.</p>
        </div>
      ) : null}

      <div className="mt-4 space-y-1">
        {next ? (
          <p className="max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">
            {next} <AlertsLink pregame={evening} />
          </p>
        ) : null}
        <PricesAsOf desk={desk} />
      </div>
    </Panel>
  );
}

/** Picks with how often each hits; against `need` when they stand alone. */
function PickList({ picks, need, className }: { picks: ScoredPick[]; need?: number; className?: string }) {
  return (
    <ol className={cn("divide-y divide-[var(--grid)] border-y border-[var(--grid)]", className)}>
      {picks.map((c) => (
        <li key={c.key} className="grid gap-x-6 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(180px,260px)] sm:items-center">
          <div className="min-w-0">
            <div className="text-[16px] font-medium text-[var(--fg)]">{c.player}</div>
            <PickWords pick={c} className="text-[16px] text-[var(--fg-muted)]" />
            <Standing pick={c} />
            <div className="text-[13px] text-[var(--fg-dim)]">{gameWords(c)}</div>
            <Did pick={c} />
          </div>
          <ChanceMeter p={countedOf(c)} need={need} />
        </li>
      ))}
    </ol>
  );
}

function Row({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="sm:contents">
      <dt className="text-[13px] text-[var(--fg-dim)] sm:pt-0.5 sm:text-[14px]">{term}</dt>
      <dd className="max-w-[62ch] text-[var(--fg-muted)]">{children}</dd>
    </div>
  );
}

function suggest(stake: number, budget: number): string {
  const d = wholeDollars(stake);
  return d < 1
    ? `Less than $1 on a ${money(budget, 0)} budget, so it's hardly worth the trouble.`
    : `${money(d, 0)} or less, going by the ${money(budget, 0)} budget in Settings.`;
}
