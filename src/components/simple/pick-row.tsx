"use client";

import { Check, ChevronDown, Plus } from "lucide-react";
import Link from "next/link";
import { TopMark } from "@/components/good/marks";
import { Standing } from "@/components/simple/standing";
import { HitBar, Way } from "@/components/simple/ticket";
import { OutOf, VerdictWord } from "@/components/simple/verdict";
import { Button } from "@/components/ui/button";
import { Details } from "@/components/ui/details";
import { candidateSlipLeg } from "@/lib/client/candidates";
import { MAX_LEGS, type useSlip } from "@/lib/client/desk";
import { countedOf, type PickCandidate } from "@/lib/pick";
import { monthDay, timeOfDay, unbroken } from "@/lib/format";
import { didWords, gameWords, inEntryWords, isGood, oneWayWords, plainStat, pressWord, pricedBy, recentWords, relatedWords, sinceShown, tieWords, whyVerdict, winsWith, type Bars, type Judged, type PickLike } from "@/lib/plain";
import type { PayoutEntry } from "@/lib/types";
import { cn } from "@/lib/utils";

/** "Less than 11.5 points", with the button to press in the app standing out. `press`: what it says, in an app where that's something else. */
export function PickWords({ pick, press = pressWord(pick.side), className }: { pick: PickLike; press?: string; className?: string }) {
  return (
    <span className={className}>
      <Way side={pick.side} className="mr-1.5 inline-block h-[0.8em] w-[0.8em]" />
      <span className="font-bold text-[var(--fg)]">
        {press} than {pick.line}
      </span>{" "}
      <span className="inline-block">{plainStat(pick.stat)}</span>
    </span>
  );
}

/** Adds a pick to the slip, or says it's there. Quiet for picks the desk would skip. */
export function AddToSlip({ judged: { c, verdict }, slip, inEntry }: { judged: Judged; slip: ReturnType<typeof useSlip>; inEntry?: PayoutEntry }) {
  const leg = candidateSlipLeg(c);
  if (slip.has(leg.id)) {
    return (
      <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px]">
        <span className="inline-flex h-11 items-center gap-1.5 text-[var(--fg-muted)]">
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
    <Button variant={good ? "default" : "secondary"} size="mid" disabled={full} onClick={() => slip.add(leg)}>
      <Plus size={16} aria-hidden /> {full ? `Your slip is full (${MAX_LEGS})` : good || verdict === "number" ? "Add to my slip" : "Add it anyway"}
    </Button>
  );
}

/** A pick with how often it hits and its verdict; tap it for the reason. */
export function PickRow({
  judged,
  bars,
  slip,
  inEntry,
  unnamed,
  top,
  where,
  bar,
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
  /** Draw it against what it needs, where there are only a few. */
  bar?: boolean;
  open?: boolean;
}) {
  const { c, verdict } = judged;
  const rated = verdict !== "unsure" && verdict !== "started";
  const drawn = bar && rated;
  return (
    <Details
      className="group/pick border-t border-[var(--grid)] first:border-t-0"
      open={open}
      summary={
        // On a phone the game and the last games get the full width, under the number.
        <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 px-4 py-3.5 hover:bg-[var(--panel-2)] lg:px-5 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0">
            {top ? <TopMark className="mb-0.5" /> : null}
            {unnamed ? null : <span className="block text-[17px] font-bold leading-[22px]">{c.player}</span>}
            <PickWords pick={c} className={cn("block text-[16px] leading-[22px]", unnamed ? "text-[17px]" : "text-[var(--fg-muted)]")} />
          </span>
          {drawn ? (
            <span />
          ) : (
            <span className="w-[86px] text-right">
              {rated ? <OutOf p={countedOf(c)} need={bars.trio} quiet={!isGood(verdict) && !inEntry} /> : null}
              <VerdictWord verdict={inEntry ? "play" : verdict} word={inEntry ? "In today's entry" : undefined} />
            </span>
          )}
          <ChevronDown size={18} className="shrink-0 text-[var(--fg-dim)] transition-transform group-open/pick:rotate-180" aria-hidden />
          <span className="col-span-3 mt-0.5 space-y-0.5 text-[14px] leading-[19px] text-[var(--fg-dim)] empty:hidden">
            <Standing pick={c} />
            {where ? <span className="block">{unbroken(gameWords(c))}</span> : null}
            <Did pick={c} className="block" />
          </span>
          {drawn ? <HitBar p={countedOf(c)} need={bars.trio} className="col-span-3 mt-2" /> : null}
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
  return did ? <span className={cn("text-[14px] leading-[19px] text-[var(--fg-dim)]", className)}>{did}</span> : null;
}

/** The numbers behind it, newest first, with the games the pick would have won standing out. */
export function LastGames({ pick: { recent, line, side } }: { pick: PickCandidate }) {
  if (!recent?.values.length) return null;
  const won = (v: number) => (side === "over" ? v > line : v < line);
  const any = recent.values.some(won);
  return (
    <div className="mt-1.5">
      <ul className="flex flex-wrap gap-1 text-[var(--fg)]">
        {recent.values.map((v, i) => (
          <li
            key={i}
            className={cn(
              "max-w-10 flex-1 basis-[26px] rounded-md px-0.5 py-0.5 text-center text-[14px] tabular-nums",
              won(v) ? "bg-[var(--tint)] font-bold text-[var(--tint-fg)]" : "bg-[var(--panel-3)] text-[var(--fg-muted)]",
            )}
          >
            {v}
            {won(v) ? <span className="sr-only"> (would have won)</span> : null}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[14px] text-[var(--fg-dim)]">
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
  const stands = verdict === "started" ? [] : [sinceShown(c), relatedWords(c)].filter((s) => s != null);
  return (
    <div className="space-y-3.5 px-4 pb-5 pt-0.5 text-[15px] leading-relaxed lg:px-5">
      <p className="max-w-[62ch]">{(inEntry && inEntryWords(judged, inEntry, bars)?.why) ?? whyVerdict(judged, bars)}</p>
      {stands.map(({ why }) => (
        <p key={why} className="max-w-[62ch] text-[var(--fg-muted)]">
          {why}
        </p>
      ))}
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
