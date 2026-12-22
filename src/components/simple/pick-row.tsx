"use client";

import { Check, ChevronDown, Plus } from "lucide-react";
import Link from "next/link";
import { TopMark } from "@/components/good/marks";
import { ChanceMeter, VerdictChip } from "@/components/simple/verdict";
import { Button } from "@/components/ui/button";
import { Details } from "@/components/ui/details";
import { candidateSlipLeg } from "@/lib/client/candidates";
import { MAX_LEGS, type useSlip } from "@/lib/client/desk";
import { countedOf, type PickCandidate } from "@/lib/pick";
import { monthDay, timeOfDay, unbroken } from "@/lib/format";
import { didWords, gameWords, inEntryWords, isGood, mineWords, oneWayWords, plainStat, pressWord, pricedBy, recentWords, sinceShown, tieWords, whyVerdict, winsWith, type Bars, type Judged, type PickLike } from "@/lib/plain";
import type { PayoutEntry } from "@/lib/types";
import { cn } from "@/lib/utils";

/** "Less than 11.5 points", with the button to press in the app standing out. `press`: what it says, in an app where that's something else. */
export function PickWords({ pick, press = pressWord(pick.side), className }: { pick: PickLike; press?: string; className?: string }) {
  return (
    <span className={className}>
      <span className="font-semibold text-[var(--fg)]">{press}</span> than {pick.line} {plainStat(pick.stat)}
    </span>
  );
}

/** Where a pick stands with you: it's yours already, or it isn't what the desk said before. Nothing for most. */
export function Standing({ pick, className }: { pick: PickCandidate; className?: string }) {
  const mine = mineWords(pick);
  const since = sinceShown(pick);
  if (!mine && !since) return null;
  return (
    <span className={cn("flex flex-wrap items-center gap-x-2 text-[13px] leading-snug text-[var(--fg-muted)]", className)}>
      {mine ? (
        <span className="inline-flex items-center gap-1 font-medium text-[var(--fg)]">
          <Check size={13} className="shrink-0 text-[var(--accent)]" aria-hidden /> {mine}
        </span>
      ) : null}
      {since?.short}
    </span>
  );
}

/** Adds a pick to the slip, or says it's there. Quiet for picks the desk would skip. */
export function AddToSlip({ judged: { c, verdict }, slip, inEntry }: { judged: Judged; slip: ReturnType<typeof useSlip>; inEntry?: PayoutEntry }) {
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
  const good = isGood(verdict) || inEntry != null;
  return (
    <Button variant={good ? "default" : "secondary"} className="h-10" disabled={full} onClick={() => slip.add(leg)}>
      <Plus size={16} aria-hidden /> {full ? `Your slip is full (${MAX_LEGS})` : good || verdict === "number" ? "Add to my slip" : "Add it anyway"}
    </Button>
  );
}

/** A pick with its verdict; tap it for the reason. */
export function PickRow({
  judged,
  bars,
  slip,
  inEntry,
  unnamed,
  top,
  where,
  open,
}: {
  judged: Judged;
  bars: Bars;
  slip: ReturnType<typeof useSlip>;
  /** The entry at the top of the Picks page, when this pick is in it: it's said here too. */
  inEntry?: PayoutEntry;
  /** The player's name is already above the list. */
  unnamed?: boolean;
  /** It's the pick of the day. */
  top?: boolean;
  /** Say which game, where the list isn't already one game's. */
  where?: boolean;
  open?: boolean;
}) {
  const { c, verdict } = judged;
  const rated = verdict !== "unsure" && verdict !== "started";
  // In the entry the picks count together, so one a little short by itself isn't held to the bar.
  const need = inEntry && countedOf(c) < bars.trio ? undefined : bars.trio;
  return (
    <Details
      className="group/pick border-t border-[var(--grid)]"
      open={open}
      summary={
        // On a phone the game and the last games get the full width, under the label.
        <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-3.5 hover:bg-[var(--panel-2)] sm:grid-cols-[minmax(0,1fr)_minmax(150px,230px)_172px] sm:gap-x-5 lg:max-xl:grid-cols-[minmax(0,1fr)_180px_172px] [&::-webkit-details-marker]:hidden">
          <span className="min-w-0">
            {top ? <TopMark className="mb-0.5" /> : null}
            {unnamed ? null : <span className="block text-[16px] font-medium leading-snug text-[var(--fg)]">{c.player}</span>}
            <PickWords pick={c} className={cn("block leading-snug text-[var(--fg-muted)]", unnamed ? "text-[16px]" : "text-[15px]")} />
          </span>
          <span className="flex items-center justify-end gap-2 sm:col-start-3 sm:row-span-2 sm:row-start-1 sm:justify-between">
            <VerdictChip verdict={inEntry ? (c.adjusted === false ? "play" : "check") : verdict} word={inEntry ? "In today's entry" : undefined} />
            <ChevronDown size={16} className="shrink-0 text-[var(--fg-dim)] transition-transform group-open/pick:rotate-180" aria-hidden />
          </span>
          <span className="col-span-2 space-y-0.5 sm:col-span-1 sm:col-start-1 sm:row-start-2">
            <Standing pick={c} />
            {where ? <span className="block text-[13px] leading-snug text-[var(--fg-dim)]">{unbroken(gameWords(c))}</span> : null}
            <Did pick={c} className="block" />
          </span>
          {rated ? <ChanceMeter p={countedOf(c)} need={need} className="col-span-2 mt-2 sm:col-span-1 sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:mt-0" /> : null}
        </summary>
      }
    >
      <PickDetail judged={judged} bars={bars} slip={slip} inEntry={inEntry} />
    </Details>
  );
}

/** What the player did lately, in one short line. Nothing until it's read, or when box scores can't say. */
export function Did({ pick, className }: { pick: PickCandidate; className?: string }) {
  const did = didWords(pick);
  return did ? <span className={cn("text-[13px] leading-snug text-[var(--fg-dim)]", className)}>{did}</span> : null;
}

/** The numbers behind it, newest first, with the games the pick would have won standing out. */
function LastGames({ pick: { recent, line, side } }: { pick: PickCandidate }) {
  if (!recent?.values.length) return null;
  const won = (v: number) => (side === "over" ? v > line : v < line);
  const any = recent.values.some(won);
  return (
    <div className="mt-1.5">
      <ul className="flex flex-wrap gap-1">
        {recent.values.map((v, i) => (
          <li
            key={i}
            className={cn(
              "min-w-8 rounded-md px-1.5 py-0.5 text-center text-[13px] tabular-nums",
              won(v) ? "bg-[color-mix(in_srgb,var(--good)_16%,transparent)] font-semibold text-[var(--good-text)]" : "bg-[var(--panel-3)] text-[var(--fg-muted)]",
            )}
          >
            {v}
            {won(v) ? <span className="sr-only"> (would have won)</span> : null}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[13px] text-[var(--fg-dim)]">
        Newest first, starting {monthDay(recent.latest)}.{any ? " Green ones would have won." : ""}
      </p>
    </div>
  );
}

/** Why a pick got its verdict, what wins it, and the button to add it. */
function PickDetail({ judged, bars, slip, inEntry }: { judged: Judged; bars: Bars; slip: ReturnType<typeof useSlip>; inEntry?: PayoutEntry }) {
  const { c, verdict } = judged;
  const wins = winsWith(c);
  const recent = recentWords(c);
  const facts: [string, React.ReactNode][] = [];
  if (wins) facts.push(["Wins with", wins]);
  if (recent)
    facts.push([
      "Lately",
      <>
        {recent}
        <LastGames pick={c} />
      </>,
    ]);
  if (c.injury?.note) facts.push(["Injury news", `${c.injury.note} (ESPN)`]);
  if (verdict !== "started") facts.push(["Priced by", pricedBy(c)]);
  if (verdict !== "started" && c.lineAsOf) facts.push(["PrizePicks", `Had this number at ${timeOfDay(c.lineAsOf)}`]);
  const notes = [oneWayWords(c), tieWords(c)].filter((n) => n != null);
  const since = verdict === "started" ? null : sinceShown(c);
  return (
    <div className="space-y-3.5 px-4 pb-4 pt-0.5 text-[15px] leading-relaxed">
      <p className="max-w-[62ch] text-[var(--fg)]">{(inEntry && inEntryWords(judged, inEntry, bars)?.why) ?? whyVerdict(judged, bars)}</p>
      {since ? <p className="max-w-[62ch] text-[var(--fg-muted)]">{since.why}</p> : null}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1 text-[14px]">
        {facts.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-[var(--fg-dim)]">{k}</dt>
            <dd className="text-[var(--fg-muted)]">{v}</dd>
          </div>
        ))}
      </dl>
      {notes.length ? <p className="max-w-[62ch] text-[14px] text-[var(--fg-muted)]">{notes.join(" ")}</p> : null}
      {verdict === "sit" || verdict === "started" ? null : <AddToSlip judged={judged} slip={slip} inEntry={inEntry} />}
    </div>
  );
}
