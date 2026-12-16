"use client";

import { CircleAlert, CircleCheck, Clock3, Hand, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { PickWords } from "@/components/simple/pick-row";
import { Panel, PricesAsOf } from "@/components/simple/parts";
import { ChanceMeter } from "@/components/simple/verdict";
import { Button, buttonVariants } from "@/components/ui/button";
import { candidateSlipLeg } from "@/lib/client/candidates";
import type { useSlip } from "@/lib/client/desk";
import type { useDeskLines } from "@/lib/client/desk-lines";
import { money, startTime } from "@/lib/format";
import { countedOf, type ScoredPick } from "@/lib/pick";
import { atLeast, callWords, entryTitle, lookAgain, lookAgainWords, overTime, payWords, times, wholeDollars, winWords, type Call, type CallKind } from "@/lib/plain";
import { sizeStake } from "@/lib/pricing/ev";

const LOOK: Record<CallKind, { Icon: LucideIcon; color: string }> = {
  play: { Icon: CircleCheck, color: "var(--good)" },
  check: { Icon: CircleAlert, color: "var(--warn)" },
  one: { Icon: Hand, color: "var(--fg-muted)" },
  nothing: { Icon: Hand, color: "var(--fg-muted)" },
  wait: { Icon: Clock3, color: "var(--fg-muted)" },
  empty: { Icon: Clock3, color: "var(--fg-muted)" },
};

const game = (c: ScoredPick) => [c.team && c.opponent ? `${c.team} vs ${c.opponent}` : c.league, startTime(c.startsAt)].join(", ");

/** The page in one card: what to play right now, or that nothing is worth it and why. */
export function AnswerCard({
  call,
  desk,
  slip,
  onFill,
}: {
  call: Call;
  desk: ReturnType<typeof useDeskLines>;
  slip: ReturnType<typeof useSlip>;
  /** Puts the entry on the slip, in place of what's there. */
  onFill: (picks: ScoredPick[]) => void;
}) {
  const { bars, settings } = desk;
  const { Icon, color } = LOOK[call.kind];
  const { title, why } = callWords(call, bars);
  const again = lookAgain(desk.candidates, desk.now);
  const entry = call.entry;
  const picks = entry?.legs.map((l) => l.c) ?? [];
  const best = call.closest[0];
  const ids = picks.map((c) => candidateSlipLeg(c).id);
  const onSlip = picks.length > 0 && slip.legs.length === picks.length && ids.every((id) => slip.has(id));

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

      {entry?.result ? (
        <>
          <ol className="mt-5 divide-y divide-[var(--grid)] border-y border-[var(--grid)]">
            {picks.map((c) => (
              <li key={c.key} className="grid gap-x-6 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(180px,260px)] sm:items-center">
                <div className="min-w-0">
                  <div className="text-[16px] font-medium text-[var(--fg)]">{c.player}</div>
                  <PickWords pick={c} className="text-[16px] text-[var(--fg-muted)]" />
                  <div className="text-[13px] text-[var(--fg-dim)]">{game(c)}</div>
                </div>
                <ChanceMeter p={countedOf(c)} need={bars.need} />
              </li>
            ))}
          </ol>
          <dl className="mt-4 grid gap-x-5 gap-y-2.5 text-[15px] leading-relaxed sm:grid-cols-[auto_minmax(0,1fr)]">
            <Row term="Enter it as">
              A <span className="font-medium text-[var(--fg)]">{entryTitle(entry.entry)}</span>.{" "}
              {call.kind === "check"
                ? `Only play it if the app shows ${atLeast(call.needs!)} or more for both hitting (normal is ${times(call.normal!)}).`
                : payWords(entry.entry)}
            </Row>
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
        </>
      ) : best && (call.kind === "nothing" || call.kind === "one") ? (
        <div className="mt-5 rounded-lg bg-[var(--panel-2)] px-4 py-3.5">
          <div className="text-[13px] text-[var(--fg-dim)]">{call.kind === "one" ? "The good one" : "Closest to good enough"}</div>
          <div className="mt-0.5 text-[16px] text-[var(--fg-muted)]">
            <span className="font-medium text-[var(--fg)]">{best.player}</span> · <PickWords pick={best} />
          </div>
          <ChanceMeter p={countedOf(best)} need={bars.need} big className="mt-3" />
          {call.kind === "nothing" ? <p className="mt-2.5 text-[13px] text-[var(--fg-dim)]">The bar has to reach the white line before a pick makes money.</p> : null}
        </div>
      ) : null}

      <div className="mt-4 space-y-1">
        {again && call.kind !== "play" && call.kind !== "check" ? <p className="text-[15px] leading-relaxed text-[var(--fg-muted)]">{lookAgainWords(again)}</p> : null}
        <PricesAsOf desk={desk} />
      </div>
    </Panel>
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
