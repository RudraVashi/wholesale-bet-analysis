"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useWide } from "@/components/layout/head-slot";
import { Elsewhere } from "@/components/simple/app-switch";
import { SentToday } from "@/components/simple/kept-plays";
import { AlertsLink, COLUMNS, Fold, Headline, Nearest, PricesAsOf } from "@/components/simple/parts";
import { More, PlayTop } from "@/components/simple/play";
import { HitBar, SmallLeg, Ticket } from "@/components/simple/ticket";
import { Button } from "@/components/ui/button";
import { appNeeds, APPS, appsRecord, appsTitle, NORMAL_UNDERDOG, type AppNow, type AppPick } from "@/lib/apps";
import type { useDeskLines } from "@/lib/client/desk-lines";
import { timeOfDay } from "@/lib/format";
import { needInHundred } from "@/lib/plain";
import { appLeg, appPlay, type PlayApp } from "@/lib/plays";

type Desk = ReturnType<typeof useDeskLines>;

/** How many of the other good ones are listed before the rest. */
const GOOD_SHOWN = 4;

/** Another app's picks: what to play there, or that nothing is worth it and why. `again`: you're in on something already. */
export function AppPicks({ at, desk, live, again }: { at: AppNow; desk: Desk; live: ReadonlySet<PlayApp>; again: boolean }) {
  const { app, yours, entry, good, near } = at;
  const { minEv } = desk.settings;
  const { now } = desk;
  const plays = useMemo(() => [yours, entry].flatMap((e) => (e ? [appPlay(e, minEv, now)] : [])), [yours, entry, minEv, now]);
  const [play, ...rest] = plays;
  const wide = useWide();
  const more = rest.length ? <More plays={rest} all={plays} desk={desk} wide={wide} /> : null;
  const { name } = APPS[app];
  const said = appsRecord(desk.cheat.data?.pregame?.apps, [app]);
  const normal = needInHundred(appNeeds(NORMAL_UNDERDOG, minEv));
  const [all, setAll] = useState(false);
  const shown = all || good.length <= GOOD_SHOWN + 1 ? good : good.slice(0, GOOD_SHOWN);
  return (
    <div className={COLUMNS}>
      <div className="space-y-5">
        {play ? (
          <PlayTop key={play.key} play={play} desk={desk} again={again}>
            {wide ? null : more}
            <SentToday desk={desk} app={app} />
          </PlayTop>
        ) : (
          <>
            <Headline id="answer" title={good.length ? (good.length > 1 ? "Good ones, but all in one game" : "One good pick, nothing to go with it") : at.at ? "Nothing worth playing right now" : `Can't see ${name} right now`}>
              {good.length ? "An entry takes at least two, from different games." : at.at ? checked(at) : unseen(desk)} {at.at ? <AlertsLink pregame={desk.cheat.data?.pregame} /> : null}
            </Headline>
            <Elsewhere live={live} app={app} />
            <SentToday desk={desk} app={app} />
          </>
        )}
      </div>
      <div className="space-y-6">
        {wide ? more : null}
        {good.length ? (
          <section aria-labelledby="also-good">
            <h2 id="also-good" className="heading mb-3.5">
              {play ? "Also good" : "Good by itself"}
            </h2>
            <Ticket>
              <ul className="divide-y divide-[var(--grid)] px-[18px] py-1">
                {shown.map((p) => (
                  <Row key={p.key} p={p} minEv={minEv} now={now} />
                ))}
              </ul>
              {shown.length < good.length ? (
                <div className="px-[18px] pb-[18px]">
                  <Button variant="secondary" size="mid" className="w-full" onClick={() => setAll(true)}>
                    Show the other {good.length - shown.length}
                  </Button>
                </div>
              ) : null}
            </Ticket>
          </section>
        ) : null}
        {near.length ? (
          <Nearest title="Almost good enough" note="They don't pay enough for how often they hit.">
            <ul className="divide-y divide-[var(--grid)] border-t border-[var(--grid)] px-4 lg:px-5">
              {near.map((p) => (
                <Row key={p.key} p={p} minEv={minEv} now={now} />
              ))}
            </ul>
          </Nearest>
        ) : null}
        <div className="border-b border-[var(--grid)]">
          <Fold title={`How ${name} pays`}>
            <div className="max-w-[62ch] space-y-2.5 text-[15px] leading-relaxed text-[var(--fg-muted)]">
              <p>
                {app === "underdog"
                  ? `Two picks that both hit pay 3.5 times your money, where PrizePicks pays 3. So a normal pick there has to hit about ${normal} times in 100, ${needInHundred(desk.bars.need) - normal} fewer than in a PrizePicks 2-pick. A pick with its own multiplier pays more or less than that.`
                  : "Every pick shows its own multiplier, and an entry pays them multiplied together. The better a pick pays, the less often it has to hit."}{" "}
                The desk holds each app&apos;s numbers against the same sportsbook prices.
              </p>
              <p>
                Only play on an app that&apos;s open to you where you live.{" "}
                <Link href="/settings#apps" className="link">
                  Choose your apps
                </Link>
              </p>
            </div>
          </Fold>
          {said ? (
            <Fold title="How these have done">
              <p className="max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">{said}</p>
            </Fold>
          ) : null}
        </div>
        <PricesAsOf desk={desk} />
      </div>
    </div>
  );
}

function Row({ p, minEv, now }: { p: AppPick; minEv: number; now: number }) {
  return (
    <li className="py-3.5">
      <SmallLeg leg={appLeg(p, minEv)} now={now} size={21} copy />
      <HitBar p={p.chance} need={appNeeds(p, minEv)} className="mt-2" />
    </li>
  );
}

const checked = ({ app, lines, at }: AppNow) =>
  `The desk checked ${lines.toLocaleString("en-US")} of ${APPS[app].name}'s numbers at ${timeOfDay(at)}. They match what the sportsbooks say, or don't pay enough. That changes most in the last hour and a half before games.`;

/** Why there are no numbers to go by. */
export function unseen(desk: Desk): string {
  const source = desk.cheat.data?.books?.sources.find((s) => s.source === "propline");
  return source && !source.configured
    ? "The numbers come with a free PropLine key, and this desk doesn't have one yet."
    : "The desk hasn't read the numbers in the last half hour. It reads them again when there are games in the next 12 hours.";
}

/** The page when no other app is chosen. */
export function NoOtherApps() {
  return (
    <Headline title={appsTitle([])}>
      You haven&apos;t picked any apps besides PrizePicks.{" "}
      <Link href="/settings#apps" className="link">
        Choose your apps
      </Link>
    </Headline>
  );
}
