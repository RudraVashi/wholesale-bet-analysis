"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { Fragment, useState } from "react";
import { OtherAppsNote } from "@/components/apps/apps-view";
import { PastBadge, TopMark } from "@/components/good/marks";
import { useWide } from "@/components/layout/head-slot";
import { DiscountsToo } from "@/components/research/discounts";
import { AlertsLink, Checking, Columns, Fold, Heading, Headline, LabelKey, Panel, PricesAsOf } from "@/components/simple/parts";
import { PickRow, PickWords } from "@/components/simple/pick-row";
import { Button } from "@/components/ui/button";
import { useSlip } from "@/lib/client/desk";
import { useGoodPicks } from "@/lib/client/good-picks";
import { timeOfDay } from "@/lib/format";
import { ALSO_WORDS, alsoTitle, goodCount, pastScore, waitingWords, type GoodPick, type GoodPicks, type PastPick } from "@/lib/good-picks";
import { gameWords, inHundred, needInHundred } from "@/lib/plain";

/** How many to check first are listed before "Show the other 6". */
const LOOK_SHOWN = 4;

/** Every good pick of the day in one place: the ones to play now, the ones to check first, and how the earlier ones did. */
export function SimpleGood() {
  const { desk, inEntry, list, words, next, closest, record } = useGoodPicks();
  const slip = useSlip();
  const wide = useWide();
  const [all, setAll] = useState(false);
  if (!desk.ready) return <Checking />;

  const good = goodCount(list);
  const { carried } = list;
  const look = all || list.look.length <= LOOK_SHOWN + 1 ? list.look : list.look.slice(0, LOOK_SHOWN);
  const row = (g: GoodPick, under = false) => (
    <PickRow key={g.c.key} judged={g} bars={desk.bars} slip={slip} inEntry={inEntry.get(g.c.key)} top={g.top} where={!under} unnamed={under} />
  );
  const rows = (picks: GoodPick[]) => (
    <Panel className="overflow-hidden [&>details:first-child]:border-t-0">
      {picks.map((g) => (
        <Fragment key={g.c.key}>
          {row(g)}
          {g.also.length ? (
            <details className="group/also">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 px-4 pb-3.5 text-[14px] text-[var(--fg-muted)] hover:text-[var(--fg)] [&::-webkit-details-marker]:hidden">
                {alsoTitle(g)}
                <ChevronDown size={16} className="shrink-0 text-[var(--fg-dim)] transition-transform group-open/also:rotate-180" aria-hidden />
              </summary>
              <p className="max-w-[62ch] px-4 pb-3.5 text-[14px] leading-relaxed text-[var(--fg-muted)]">{ALSO_WORDS}</p>
              {g.also.map((a) => row(a, true))}
            </details>
          ) : null}
        </Fragment>
      ))}
    </Panel>
  );
  const waiting = waitingWords(list.waiting);
  const discounts = { seen: desk.cheat.data?.discounts, candidates: desk.candidates, payouts: desk.payouts, settings: desk.settings, now: desk.now };

  const soon = next ? (
    <>
      {next} <AlertsLink pregame={desk.cheat.data?.pregame} />
    </>
  ) : null;
  const head = (
    <div>
      <Headline title={words.title}>
        {words.then ?? words.why}{" "}
        {words.entry ? (
          <Link href="/" className="link whitespace-nowrap">
            See how to enter it
          </Link>
        ) : null}
      </Headline>
      {good ? null : <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">{soon}</p>}
    </div>
  );
  const aside = (
    <div className="space-y-4">
      {good ? <p className="max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">{soon}</p> : null}
      {waiting ? <p className="max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">{waiting}</p> : null}
      <PricesAsOf desk={desk} />
      <div className="border-b border-[var(--grid)]">
        {words.then ? (
          <Fold title="When a pick is good">
            <p className="max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">{words.why}</p>
          </Fold>
        ) : null}
        {record ? (
          <Fold title="How good picks have done" open={wide}>
            <p className="max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">{record}</p>
          </Fold>
        ) : null}
        <Fold title="What the labels mean">
          <LabelKey />
        </Fold>
      </div>
    </div>
  );

  return (
    <Columns head={head} aside={aside}>
      <div className="space-y-6">
        <OtherAppsNote desk={desk} />

        {list.now.map((d) => (
          <section key={d.day} aria-label={`Good picks: ${d.label}`} className="space-y-3">
            {list.now.length > 1 || d.label !== "Today" ? <Heading>{d.label}</Heading> : null}
            {rows(d.picks)}
          </section>
        ))}

        {carried.length ? (
          <section aria-labelledby="carried" className="space-y-3">
            <Heading>
              <span id="carried">Only good in the entry</span>
            </Heading>
            <p className="max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">
              {carried.length === 1
                ? `It's a little short of ${needInHundred(desk.bars.trio)} in 100 by itself, so only play it with the rest of today's entry.`
                : `They're a little short of ${needInHundred(desk.bars.trio)} in 100 by themselves, so only play them ${good ? "with the rest of today's entry" : "together, as today's entry"}.`}
            </p>
            {rows(carried)}
          </section>
        ) : null}

        {look.length ? (
          <section aria-labelledby="to-check" className="space-y-3">
            <Heading>
              <span id="to-check">Check the number first</span>
            </Heading>
            {good || words.entry ? (
              <p className="max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">
                These would be good, but PrizePicks has probably changed the number since the desk last saw it. Only play one if the app still shows the number
                below.
              </p>
            ) : null}
            {rows(look)}
            {look.length < list.look.length ? (
              <Button variant="secondary" size="mid" className="w-full sm:w-auto" onClick={() => setAll(true)}>
                Show the other {list.look.length - look.length}
              </Button>
            ) : null}
          </section>
        ) : null}

        {closest ? <p className="max-w-[62ch] px-1 text-[15px] leading-relaxed text-[var(--fg-muted)]">{closest}</p> : null}
        <DiscountsToo {...discounts} />

        <Past days={list.past} quiet={good > 0 || words.entry} need={desk.bars.trio} />
      </div>
    </Columns>
  );
}

/** Good picks from before, with how they went. `quiet`: there are ones to play now, so other days stay folded. `need`: what a good one hits. */
function Past({ days, quiet, need }: { days: GoodPicks["past"]; quiet: boolean; need: number }) {
  return days.map(({ day, label, picks }) => (
    <details key={day} className="group/past rounded-xl bg-[var(--panel)]" open={label === "Today" || !quiet}>
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-3.5 hover:bg-[var(--panel-2)] [&::-webkit-details-marker]:hidden">
        <h2 className="min-w-0 flex-1 text-[17px] font-bold">{label === "Today" ? "Good earlier today" : `Good picks, ${label === "Yesterday" ? "yesterday" : label}`}</h2>
        <span className="text-right text-[14px] text-[var(--fg-muted)]">{pastScore(picks) ?? `${picks.length} pick${picks.length === 1 ? "" : "s"}`}</span>
        <ChevronDown size={18} className="shrink-0 text-[var(--fg-dim)] transition-transform group-open/past:rotate-180" aria-hidden />
      </summary>
      <ul>
        {picks.map((p) => (
          <PastRow key={`${p.key}|${p.startsAt}`} p={p} need={need} />
        ))}
      </ul>
    </details>
  ));
}

function PastRow({ p, need }: { p: PastPick; need: number }) {
  return (
    <li className="border-t border-[var(--grid)] px-4 py-3">
      <div className="flex items-start justify-between gap-x-4">
        <div className="min-w-0">
          {p.top ? <TopMark className="mb-0.5" /> : null}
          <div className="text-[16px] font-bold leading-snug">{p.player}</div>
          <PickWords pick={p} className="block text-[15px] leading-snug text-[var(--fg-muted)]" />
        </div>
        <PastBadge plain pick={p} className="shrink-0 pt-0.5 text-[14px]" />
      </div>
      <div className="mt-0.5 text-[14px] leading-snug text-[var(--fg-dim)]">
        {gameWords(p)}. {inHundred(p.chance, need)} in 100 at {timeOfDay(p.at)}
        {p.carried ? ", good only in that day's entry" : ""}
      </div>
      {p.why ? <p className="mt-0.5 max-w-[62ch] text-[14px] leading-snug text-[var(--fg-muted)]">{p.why}</p> : null}
    </li>
  );
}
