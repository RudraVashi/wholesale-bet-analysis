"use client";

import { ChevronDown, CircleCheck, Clock3, Eye } from "lucide-react";
import Link from "next/link";
import { Fragment, useState } from "react";
import { OtherAppsNote } from "@/components/apps/apps-view";
import { PastBadge, TopMark } from "@/components/good/marks";
import { Discounts, DiscountToPlay } from "@/components/research/discounts";
import { AlertsLink, Checking, Heading, LabelKey, Panel, PricesAsOf } from "@/components/simple/parts";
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
  const [all, setAll] = useState(false);
  if (!desk.ready) return <Checking className="mx-auto max-w-[1120px]" />;

  const good = goodCount(list);
  const { carried } = list;
  const look = all || list.look.length <= LOOK_SHOWN + 1 ? list.look : list.look.slice(0, LOOK_SHOWN);
  const [Icon, color] = good ? [CircleCheck, "var(--good)"] : words.entry ? [CircleCheck, "var(--accent)"] : list.look.length ? [Eye, "var(--warn)"] : [Clock3, "var(--fg-muted)"];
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

  return (
    <div className="mx-auto grid max-w-[1120px] gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-6">
        <Panel aria-labelledby="good-picks" className="px-4 py-5 sm:px-6">
          <div className="flex items-start gap-3.5">
            <Icon size={28} strokeWidth={2} className="mt-0.5 shrink-0" style={{ color }} aria-hidden />
            <div className="min-w-0">
              <h1 id="good-picks" className="text-balance text-[24px] font-semibold leading-tight text-[var(--fg)]">
                {words.title}
              </h1>
              <p className="mt-1.5 max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">{words.why}</p>
            </div>
          </div>
          <DiscountToPlay {...discounts} also={good > 0 || words.entry} className="mt-4" />
          <div className="mt-4 space-y-2 text-[15px] leading-relaxed text-[var(--fg-muted)]">
            {words.then ? (
              <p className="max-w-[62ch]">
                {words.then}{" "}
                {words.entry ? (
                  <Link href="/" className="link whitespace-nowrap">
                    See how to enter it
                  </Link>
                ) : null}
              </p>
            ) : null}
            {waiting ? <p className="max-w-[62ch]">{waiting}</p> : null}
            {next ? (
              <p className="max-w-[62ch]">
                {next} <AlertsLink pregame={desk.cheat.data?.pregame} />
              </p>
            ) : null}
            <PricesAsOf desk={desk} />
          </div>
        </Panel>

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
              <Button variant="secondary" className="h-10" onClick={() => setAll(true)}>
                Show the other {list.look.length - look.length}
              </Button>
            ) : null}
          </section>
        ) : null}

        {closest ? <p className="max-w-[62ch] px-1 text-[15px] leading-relaxed text-[var(--fg-muted)]">{closest}</p> : null}
        <Discounts {...discounts} ready={desk.ready} record={desk.cheat.data?.pregame?.discounts} className="px-1 text-[15px]" />

        <Past days={list.past} quiet={good > 0 || words.entry} need={desk.bars.trio} />
      </div>

      <aside className="space-y-4" aria-label="More help">
        {record ? (
          <Panel className="px-4 py-3.5">
            <h2 className="text-[15px] font-medium text-[var(--fg)]">How good picks have done</h2>
            <p className="mt-1 text-[14px] leading-relaxed text-[var(--fg-muted)]">{record}</p>
          </Panel>
        ) : null}
        <LabelKey />
      </aside>
    </div>
  );
}

/** Good picks from before, with how they went. `quiet`: there are ones to play now, so other days stay folded. `need`: what a good one hits. */
function Past({ days, quiet, need }: { days: GoodPicks["past"]; quiet: boolean; need: number }) {
  return days.map(({ day, label, picks }) => (
    <details key={day} className="group/past rounded-xl bg-[var(--panel)]" open={label === "Today" || !quiet}>
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-3.5 hover:bg-[var(--panel-2)] [&::-webkit-details-marker]:hidden">
        <h2 className="min-w-0 flex-1 text-[16px] font-medium text-[var(--fg)]">{label === "Today" ? "Good earlier today" : `Good picks, ${label === "Yesterday" ? "yesterday" : label}`}</h2>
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
          <div className="text-[16px] font-medium leading-snug text-[var(--fg)]">{p.player}</div>
          <PickWords pick={p} className="block text-[15px] leading-snug text-[var(--fg-muted)]" />
        </div>
        <PastBadge pick={p} className="shrink-0 pt-0.5 text-[14px]" />
      </div>
      <div className="mt-0.5 text-[13px] leading-snug text-[var(--fg-dim)]">
        {gameWords(p)}. {inHundred(p.chance, need)} in 100 at {timeOfDay(p.at)}
        {p.carried ? ", good only in that day's entry" : ""}
      </div>
      {p.why ? <p className="mt-0.5 max-w-[62ch] text-[13px] leading-snug text-[var(--fg-muted)]">{p.why}</p> : null}
    </li>
  );
}
