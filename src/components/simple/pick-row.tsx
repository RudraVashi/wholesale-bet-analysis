"use client";

import { Check, ChevronDown, Plus } from "lucide-react";
import Link from "next/link";
import { ChanceMeter, VerdictChip } from "@/components/simple/verdict";
import { Button } from "@/components/ui/button";
import { candidateSlipLeg } from "@/lib/client/candidates";
import { MAX_LEGS, type useSlip } from "@/lib/client/desk";
import { countedOf } from "@/lib/pick";
import { plainStat, pressWord, pricedBy, recentWords, tieWords, whyVerdict, winsWith, type Bars, type Judged, type PickLike } from "@/lib/plain";
import { cn } from "@/lib/utils";

/** "Less than 11.5 points", with the button to press in the app standing out. */
export function PickWords({ pick, className }: { pick: PickLike; className?: string }) {
  return (
    <span className={className}>
      <span className="font-semibold text-[var(--fg)]">{pressWord(pick.side)}</span> than {pick.line} {plainStat(pick.stat)}
    </span>
  );
}

/** Adds a pick to the slip, or says it's there. Quiet for picks the desk would skip. */
export function AddToSlip({ judged: { c, verdict }, slip }: { judged: Judged; slip: ReturnType<typeof useSlip> }) {
  const leg = candidateSlipLeg(c);
  if (slip.has(leg.id)) {
    return (
      <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px]">
        <span className="inline-flex h-10 items-center gap-1.5 text-[var(--fg-muted)]">
          <Check size={16} aria-hidden /> On your slip
        </span>
        <Link href="/slip" className="link">
          Open my slip
        </Link>
      </span>
    );
  }
  const full = slip.legs.length >= MAX_LEGS && !slip.legs.some((l) => l.rowId === leg.rowId);
  const good = verdict === "play" || verdict === "check";
  return (
    <Button variant={good ? "default" : "secondary"} className="h-10" disabled={full} onClick={() => slip.add(leg)}>
      <Plus size={16} aria-hidden /> {full ? `Your slip is full (${MAX_LEGS})` : good ? "Add to my slip" : "Add it anyway"}
    </Button>
  );
}

/** A pick with its verdict; tap it for the reason. */
export function PickRow({
  judged,
  bars,
  slip,
  inPlay,
  unnamed,
  open,
}: {
  judged: Judged;
  bars: Bars;
  slip: ReturnType<typeof useSlip>;
  /** Part of the entry at the top of the page, so it isn't called a skip here. */
  inPlay?: boolean;
  /** The player's name is already above the list. */
  unnamed?: boolean;
  open?: boolean;
}) {
  const { c, verdict } = judged;
  const rated = verdict !== "unsure" && verdict !== "started";
  return (
    <details className="group/pick border-t border-[var(--grid)]" open={open}>
      <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 px-4 py-3.5 hover:bg-[var(--panel-2)] sm:grid-cols-[minmax(0,1fr)_minmax(150px,230px)_172px] sm:gap-x-5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          {unnamed ? null : <span className="block truncate text-[16px] font-medium leading-snug text-[var(--fg)]">{c.player}</span>}
          <PickWords pick={c} className={cn("block leading-snug text-[var(--fg-muted)]", unnamed ? "text-[16px]" : "text-[15px]")} />
        </span>
        <span className="flex items-center justify-end gap-2 sm:order-3 sm:justify-between">
          <VerdictChip verdict={inPlay ? "play" : verdict} word={inPlay ? "In today's play" : undefined} />
          <ChevronDown size={16} className="shrink-0 text-[var(--fg-dim)] transition-transform group-open/pick:rotate-180" aria-hidden />
        </span>
        {rated ? <ChanceMeter p={countedOf(c)} need={bars.need} className="col-span-2 sm:order-2 sm:col-span-1" /> : <span className="hidden sm:order-2 sm:block" />}
      </summary>
      <PickDetail judged={judged} bars={bars} slip={slip} />
    </details>
  );
}

/** Why a pick got its verdict, what wins it, and the button to add it. */
export function PickDetail({ judged, bars, slip, className }: { judged: Judged; bars: Bars; slip: ReturnType<typeof useSlip>; className?: string }) {
  const { c, verdict } = judged;
  const wins = winsWith(c);
  const recent = recentWords(c);
  const facts: [string, React.ReactNode][] = [];
  if (wins) facts.push(["Wins with", wins]);
  if (recent) facts.push(["Lately", recent]);
  if (c.injury?.note) facts.push(["Injury news", `${c.injury.note} (ESPN)`]);
  if (verdict !== "started") facts.push(["Priced by", pricedBy(c)]);
  const tie = tieWords(c);
  return (
    <div className={cn("space-y-3.5 px-4 pb-4 pt-0.5 text-[15px] leading-relaxed", className)}>
      <p className="max-w-[62ch] text-[var(--fg)]">{whyVerdict(judged, bars)}</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1 text-[14px]">
        {facts.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-[var(--fg-dim)]">{k}</dt>
            <dd className="text-[var(--fg-muted)]">{v}</dd>
          </div>
        ))}
      </dl>
      {tie ? <p className="max-w-[62ch] text-[14px] text-[var(--fg-muted)]">{tie}</p> : null}
      {verdict === "sit" || verdict === "started" ? null : <AddToSlip judged={judged} slip={slip} />}
    </div>
  );
}
