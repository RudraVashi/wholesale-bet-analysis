"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { DiscountHint, DiscountRules, NextToIt } from "@/components/research/discount-check";
import { Heading, Panel } from "@/components/simple/parts";
import { Did, PickWords } from "@/components/simple/pick-row";
import { OutOf, VerdictWord } from "@/components/simple/verdict";
import { buttonVariants } from "@/components/ui/button";
import { Details } from "@/components/ui/details";
import { mayNotPlay, sitSentence } from "@/lib/availability";
import { canPlay, carriesPair, discountLink, foundDiscounts, sharedPartner, type DiscountCall, type FoundDiscount } from "@/lib/discount";
import { andList, timeOfDay, unbroken } from "@/lib/format";
import { normName, type PickCandidate } from "@/lib/pick";
import { barsFrom, gameWords, hitWords, inHundred, judgeAll, pricedBy, tooFew, type Bars, type Verdict } from "@/lib/plain";
import type { PregameStatus } from "@/lib/pregame";
import { canonStatKey } from "@/lib/research";
import type { DeskSettings } from "@/lib/settings";
import type { Discounts as Seen, PayoutTable } from "@/lib/types";
import { cn } from "@/lib/utils";

const CHIP: Record<DiscountCall["verdict"], [Verdict, string]> = {
  any: ["play", "Worth using"],
  good: ["play", "Worth using"],
  trio: ["trio", "Good in a 3-pick"],
  no: ["skip", "Too small"],
};

interface From {
  seen: Seen | undefined;
  candidates: PickCandidate[];
  payouts: PayoutTable;
  settings: Pick<DeskSettings, "minEdge" | "minEv">;
  now: number;
}

/** What each discount up now is worth. */
function useFound({ seen, candidates, payouts, settings: { minEdge, minEv }, now }: From, player?: string) {
  const bars = useMemo(() => barsFrom(payouts, minEdge, minEv), [payouts, minEdge, minEv]);
  const found = useMemo(() => {
    const list = seen?.list.filter((d) => !player || normName(d.player) === normName(player)) ?? [];
    return list.length && now ? foundDiscounts(list, judgeAll(candidates, bars, now), { bars, payouts, minEv, now }) : [];
  }, [seen, player, candidates, bars, payouts, minEv, now]);
  return { bars, found };
}

/** On a page about normal picks: there are discounts to play too. Nothing without one. */
export function DiscountsToo({ className, ...from }: From & { className?: string }) {
  const n = useFound(from).found.filter(canPlay).length;
  return n ? (
    <p className={cn("text-[15px] leading-relaxed text-[var(--fg-muted)]", className)}>
      {n === 1 ? "A discount is worth playing" : `${n} discounts are worth playing`} right now, too.{" "}
      <Link href="/" className="link">
        See {n === 1 ? "it" : "them"} on Picks
      </Link>
    </p>
  ) : null;
}

/**
 * The discounts on PrizePicks' board right now: what each is worth and what to put next to it. With
 * none up, or no source that shows them, it says so and points to the check for one typed in from the app.
 */
export function Discounts({
  ready,
  player,
  record,
  untitled,
  className,
  ...from
}: From & {
  ready: boolean;
  /** Only this player's, and nothing at all when they have none. */
  player?: string;
  /** How the ones the desk called worth using have done. */
  record?: PregameStatus["discounts"];
  /** What it's in says what these are. */
  untitled?: boolean;
  className?: string;
}) {
  const { seen, payouts, now } = from;
  const { bars, found } = useFound(from, player);
  if (!found.length) return player ? null : <DiscountHint now={now} seen={seen} className={className} />;

  const worth = found.filter((f) => carriesPair(f.call) && !(f.known && mayNotPlay(f.known)));
  const shared = sharedPartner(worth);
  return (
    <section aria-label="Discounts" className="space-y-3">
      {untitled ? null : <Heading note={`PrizePicks' board at ${timeOfDay(found[0]!.d.seenAt)}`}>Lowered right now</Heading>}
      <p className="max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">
        {player
          ? "PrizePicks has lowered a number of theirs for a while, so More is easier."
          : `PrizePicks has lowered ${found.length === 1 ? "one player's number" : `${found.length} numbers`} for a while, so More is easier. ${
              worth.length ? (worth.length === found.length ? "" : `${worth.length === 1 ? "One of them is" : `${worth.length} of them are`} worth using.`) : `${found.length === 1 ? "It isn't" : "None of them are"} enough for a 2-pick.`
            }`}
      </p>
      <Panel className="overflow-hidden">
        {found.map((f) => (
          <DiscountRow key={f.d.id} found={f} bars={bars} payouts={payouts} ready={ready} open={found.length === 1 && worth.length === 1} />
        ))}
      </Panel>
      {shared ? (
        <p className="max-w-[62ch] text-[14px] leading-relaxed text-[var(--fg-muted)]">
          {shared.player} is next to {shared.entries === 2 && worth.length === 2 ? "both" : `${shared.entries} of them`}. If that one misses, {shared.entries === 2 ? "both" : `all ${shared.entries}`} entries
          lose.
        </p>
      ) : null}
      {record && !player ? (
        <p className="max-w-[62ch] text-[13px] leading-relaxed text-[var(--fg-dim)]">
          Of the discounts the desk called worth using, {hitWords(record)}
          {tooFew(record.graded)}
        </p>
      ) : null}
    </section>
  );
}

function DiscountRow({ found: { d, p, call, next, known }, bars, payouts, ready, open }: { found: FoundDiscount; bars: Bars; payouts: PayoutTable; ready: boolean; open: boolean }) {
  const out = known != null && mayNotPlay(known);
  const [verdict, word]: [Verdict, string | undefined] = out ? ["sit", undefined] : call ? CHIP[call.verdict] : ["unsure", undefined];
  // Its last games are on the desk's own line for the same stat.
  const pick: PickCandidate | null = known && canonStatKey(known.stat) === canonStatKey(d.stat) ? { ...known, line: d.line, side: "over" } : null;
  const pairs = carriesPair(call);
  const link = discountLink(d, next.map((j) => j.c));
  return (
    <Details
      className="group/pick border-t border-[var(--grid)] first:border-t-0"
      open={open}
      summary={
        <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 px-4 py-3.5 hover:bg-[var(--panel-2)] lg:px-5 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0">
            <span className="block text-[17px] font-bold leading-[22px]">{d.player}</span>
            <PickWords pick={{ ...d, side: "over" }} className="block text-[16px] leading-[22px] text-[var(--fg-muted)]" />
          </span>
          <span className="w-[86px] text-right">
            {p != null ? <OutOf p={p} need={bars.trio} quiet={!pairs && call?.verdict !== "trio"} /> : null}
            <VerdictWord verdict={verdict} word={word} />
          </span>
          <ChevronDown size={18} className="shrink-0 text-[var(--fg-dim)] transition-transform group-open/pick:rotate-180" aria-hidden />
          <span className="col-span-3 mt-0.5 space-y-0.5 text-[14px] leading-[19px] text-[var(--fg-dim)]">
            <span className="block">
              {d.normal != null ? <span className="text-[var(--fg-muted)]">Usually {d.normal}. </span> : null}
              {unbroken(gameWords(d))}
            </span>
            {pick ? <Did pick={pick} className="block" /> : null}
          </span>
        </summary>
      }
    >
      <div className="space-y-3.5 px-4 pb-5 pt-0.5 text-[15px] leading-relaxed lg:px-5">
        <p className="max-w-[62ch] text-[var(--fg)]">
          {call ? call.why : d.normal == null ? "The board doesn't say what its normal number is, so the desk can't say how much easier this one is." : "The desk hasn't tested this stat on past games, so it can't say how often this hits."}
        </p>
        {out ? <p className="max-w-[62ch] text-[14px] text-[var(--fg)]">{sitSentence(known)} If they don&apos;t play, a 2-pick is refunded.</p> : null}
        {p != null && d.normal != null ? (
          <p className="max-w-[62ch] text-[14px] text-[var(--fg-muted)]">
            {d.over != null
              ? `More than ${d.normal}, the normal number, hits about ${inHundred(d.over)} in 100 going by ${pick ? pricedBy(pick) : `${d.books.length} sportsbooks`}. From there the desk works out the lower one.`
              : `No sportsbook prices the normal number, ${d.normal}, so the desk takes it as 50-50, which is how PrizePicks sets them.`}
          </p>
        ) : null}
        {pairs && p != null ? <NextToIt p={p} next={next} pays={null} payouts={payouts} bars={bars} loading={!ready} /> : null}
        {call && call.verdict !== "no" ? (
          <>
            <div>
              <a href={link.url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "secondary", size: "mid" })}>
                {!next.length || link.byHand.length ? "Open it in PrizePicks" : next.length > 1 ? "Open all three in PrizePicks" : "Open both in PrizePicks"}
              </a>
              <p className="mt-1.5 max-w-[62ch] text-[13px] leading-relaxed text-[var(--fg-dim)]">
                Nothing is entered until you do it there.{link.byHand.length ? ` Add ${andList(link.byHand)} by hand.` : ""} If the app shows another number, skip it.
              </p>
            </div>
            <DiscountRules payouts={payouts} className={cn(pairs ? "" : "pt-0.5")} />
          </>
        ) : null}
      </div>
    </Details>
  );
}
