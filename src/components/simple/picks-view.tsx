"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { SinceLastVisit } from "@/components/board/since-last-visit";
import { useWide } from "@/components/layout/head-slot";
import { DiscountHint } from "@/components/research/discount-check";
import { Discounts } from "@/components/research/discounts";
import { AppPicks, NoOtherApps } from "@/components/simple/app-picks";
import { AppSwitch, Elsewhere } from "@/components/simple/app-switch";
import { GamePicks } from "@/components/simple/game-picks";
import { AlertsLink, Checking, COLUMNS, Fold, Headline, LabelKey, Nearest, Note, PricesAsOf, RowLink, YoursOpen } from "@/components/simple/parts";
import { PickRow, PickWords } from "@/components/simple/pick-row";
import { PlayCard, PlayTop } from "@/components/simple/play";
import { Button } from "@/components/ui/button";
import { UndoBar, type Undoable } from "@/components/ui/undo-bar";
import { useApps } from "@/lib/client/apps";
import { candidateSlipLeg } from "@/lib/client/candidates";
import { useSlip } from "@/lib/client/desk";
import { useDeskLines } from "@/lib/client/desk-lines";
import { usePickOfDay } from "@/lib/client/pick-of-day";
import { usePrizePlays } from "@/lib/client/plays";
import { useStored } from "@/lib/client/store";
import { isTacoTuesday } from "@/lib/discount";
import { countedOf, normName, type PickCandidate } from "@/lib/pick";
import {
  byGame,
  callWords,
  didWords,
  eveningScore,
  eveningWords,
  inHundred,
  isGood,
  judge,
  lookAgain,
  lookAgainWords,
  needInHundred,
  scoreWords,
  stillEarly,
  tempting,
} from "@/lib/plain";
import { bestTwo, bestTwoWords, leansOn, moreTitle, type Play, type PlayApp } from "@/lib/plays";

type Desk = ReturnType<typeof useDeskLines>;

/** Kept on this device only: each device gets the welcome once. */
const WELCOME_KEY = "desk.intro.simple.v1";

/** The Simple view's home: what to play right now, at the app you're on. */
export const PicksView = () => <Picks />;

/** The same, starting on another app than PrizePicks. */
export const OtherPicks = () => <Picks other />;

function Picks({ other = false }: { other?: boolean }) {
  const asked = useSearchParams().get("app");
  const desk = useDeskLines();
  const apps = useApps(desk);
  const prize = usePrizePlays(desk);
  const slip = useSlip();
  const [change, setChange] = useState<Undoable | null>(null);
  const forget = useCallback(() => setChange(null), []);

  const chosen = apps.map((a) => a.app);
  const app: PlayApp = chosen.find((a) => a === asked) ?? (other ? chosen[0] : undefined) ?? "prizepicks";
  const live = new Set<PlayApp>([...(prize.plays.length ? ["prizepicks" as const] : []), ...apps.filter((a) => a.entry).map((a) => a.app)]);
  const at = apps.find((a) => a.app === app);

  const fill = (picks: PickCandidate[]) => {
    const before = slip.legs;
    slip.fill(picks.map(candidateSlipLeg));
    setChange({ text: `Put ${picks.length} picks on your slip.`, undo: () => slip.fill(before) });
  };

  return (
    <div className="space-y-3.5 lg:space-y-0">
      <AppSwitch chosen={chosen} app={app} live={live} />
      {!desk.ready ? <Checking /> : other && !chosen.length ? <NoOtherApps /> : at ? <AppPicks key={app} at={at} desk={desk} live={live} /> : <PrizePicks {...prize} desk={desk} slip={slip} live={live} onFill={fill} />}
      {change ? <UndoBar change={change} onClose={forget} /> : null}
    </div>
  );
}

/** How many of the nearest are listed, with nothing to play and with something. */
const NEAREST = { alone: 4, beside: 3 };

function PrizePicks({
  call,
  inEntry,
  judged,
  plays,
  desk,
  slip,
  live,
  onFill,
}: ReturnType<typeof usePrizePlays> & { desk: Desk; slip: ReturnType<typeof useSlip>; live: ReadonlySet<PlayApp>; onFill: (picks: PickCandidate[]) => void }) {
  const { bars, now, payouts, candidates, cheat } = desk;
  const evening = cheat.data?.pregame;
  const [top, ...rest] = plays;
  const kind = call.kind === "play" || call.kind === "check" ? "nothing" : call.kind;
  const again = lookAgain(candidates, now);
  const words = top ? null : callWords(kind, call, bars, { early: stillEarly(evening, now), nextLookAt: evening?.nextLookAt });
  const next = top || kind === "hold" ? null : ((evening && eveningWords(evening, now, false)) ?? (again && lookAgainWords(again)));

  const nearest = useMemo(() => {
    const taken = new Set(plays.flatMap((p) => p.legs.map((l) => normName(l.player))));
    return call.closest.filter((c) => !taken.has(normName(c.player))).map((c) => judge(c, bars, now));
  }, [plays, call.closest, bars, now]);
  // With something to play, the good ones left over are on their own page, and these are the ones to wait for.
  const near = top ? nearest.filter((j) => j.verdict === "skip").slice(0, NEAREST.beside) : kind === "nothing" || kind === "short" ? nearest.slice(0, NEAREST.alone) : [];

  // Beside the first on a wide screen, right under it on a phone.
  const wide = useWide();
  const more = rest.length ? <More plays={rest} all={plays} desk={desk} wide={wide} /> : null;
  const asides = (
    <>
      <SinceLastVisit now={now} plain />
      <Welcome />
    </>
  );

  return (
    <div className={COLUMNS}>
      <div className="space-y-5">
        {top ? (
          <PlayTop key={top.key} play={top} desk={desk} onFill={onFill}>
            {wide ? null : more}
          </PlayTop>
        ) : (
          <>
            <Headline id="answer" title={words!.title}>
              {words!.why} {next} {next ? <AlertsLink pregame={evening} /> : null}
            </Headline>
            <Elsewhere live={live} app="prizepicks" />
          </>
        )}
        {wide ? asides : null}
      </div>

      <div className="space-y-6">
        {wide ? more : null}
        {near.length ? (
          <Nearest title={kind === "short" && !top ? "The best so far" : "Almost good enough"} note={`${top ? "Wait for these. " : ""}Each needs ${needInHundred(bars.trio)} in a 3-pick.`}>
            {near.map((j) => (
              <PickRow key={j.c.propKey} judged={j} bars={bars} slip={slip} where bar={!top} />
            ))}
            {top ? null : <BestTwo picks={near.map((j) => j.c)} payouts={payouts} onFill={onFill} />}
          </Nearest>
        ) : null}
        {wide ? null : asides}
        <div className="border-b border-[var(--grid)]">
          <YoursOpen payouts={desk.payouts} />
          <Lists judged={judged} inEntry={inEntry} desk={desk} slip={slip} />
        </div>
        <PricesAsOf desk={desk} />
      </div>
    </div>
  );
}

/** The other things to play: open where there's room, or else a tap away. */
function More({ plays, all, desk, wide }: { plays: Play[]; all: Play[]; desk: Desk; wide: boolean }) {
  const shared = leansOn(all);
  const cards = (
    <>
      <ul className="grid gap-4 sm:grid-cols-[repeat(auto-fit,minmax(290px,1fr))]">
        {plays.map((p) => (
          <PlayCard key={p.key} play={p} desk={desk} />
        ))}
      </ul>
      {shared ? <p className="mt-3 max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">{shared}</p> : null}
    </>
  );
  return wide ? (
    <section aria-labelledby="more">
      <h2 id="more" className="heading mb-3.5">
        {moreTitle(plays)}
      </h2>
      {cards}
    </section>
  ) : (
    <Fold title={moreTitle(plays)}>
      {cards}
    </Fold>
  );
}

/** What playing the nearest two anyway comes to, for someone who's going to. */
function BestTwo({ picks, payouts, onFill }: { picks: PickCandidate[]; payouts: Desk["payouts"]; onFill: (picks: PickCandidate[]) => void }) {
  const two = bestTwo(picks, payouts);
  return two ? (
    <div className="space-y-3 border-t border-[var(--grid)] px-4 pb-5 pt-3.5 lg:px-5">
      <p className="max-w-[56ch] text-[15px] leading-[21px] text-[var(--fg-muted)]">{bestTwoWords(two.back)}</p>
      <Button variant="secondary" size="mid" className="w-full sm:w-auto" onClick={() => onFill(two.picks)}>
        Put those two on my slip
      </Button>
    </div>
  ) : null;
}

/** Everything behind the answer, a tap away. */
function Lists({ judged, inEntry, desk, slip }: Pick<ReturnType<typeof usePrizePlays>, "judged" | "inEntry"> & { desk: Desk; slip: ReturnType<typeof useSlip> }) {
  const { bars, now, cheat, candidates, payouts, settings, lines } = desk;
  const seen = cheat.data?.discounts;
  const games = useMemo(() => byGame(judged), [judged]);
  const hot = useMemo(() => tempting(judged, inEntry).slice(0, 3), [judged, inEntry]);
  const good = judged.filter((j) => isGood(j.verdict)).length;
  const check = judged.filter((j) => j.verdict === "number").length;
  const day = usePickOfDay({ cheat: cheat.data, cheatLoading: cheat.loading, payouts, candidates, boardsReady: lines.boardsReady, availability: lines.availability, now });
  const evening = cheat.data?.pregame && eveningScore(cheat.data.pregame);
  return (
    <>
      <RowLink href="/good-picks" note={[good ? `${good} now` : null, check ? `${check} to check` : null].filter(Boolean).join(", ") || undefined}>
        All good picks
      </RowLink>
      {games.length ? (
        <Fold title={games.length === 1 ? "The next game" : `All ${games.length} games`} note={`${judged.length.toLocaleString("en-US")} picks`}>
          <p className="mb-3.5 max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">
            To make money a pick has to hit about {needInHundred(bars.trio)} times in 100 in a 3-pick, or {needInHundred(bars.need)} in a 2-pick.
          </p>
          <div className="space-y-2.5">
            {games.map((g) => (
              <GamePicks key={g.key} game={g} bars={bars} slip={slip} inEntry={inEntry} open={false} />
            ))}
          </div>
          <details className="group/key mt-3">
            <summary className="link inline-flex min-h-11 cursor-pointer list-none items-center text-[15px] [&::-webkit-details-marker]:hidden">What the labels mean</summary>
            <div className="mt-2">
              <LabelKey />
            </div>
          </details>
        </Fold>
      ) : null}
      {seen?.list.length ? (
        <Fold title="Lowered numbers" note={`${seen.list.length} up now`} id="discounts">
          <Discounts seen={seen} candidates={candidates} payouts={payouts} settings={settings} now={now} ready={desk.ready} record={cheat.data?.pregame?.discounts} untitled />
        </Fold>
      ) : isTacoTuesday(now) ? (
        <Fold title="Taco Tuesday">
          <DiscountHint now={now} seen={seen} className="text-[15px]" />
        </Fold>
      ) : (
        <RowLink href="/players?discount=1">A lowered number in your app?</RowLink>
      )}
      <RowLink href="/players">Look up a player</RowLink>
      {hot.length ? (
        <Fold title="Popular picks to leave alone">
          <p className="max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">
            They&apos;ve hit a lot lately, and the sportsbooks know it. Their prices still don&apos;t make them good bets.
          </p>
          <ul className="mt-3 space-y-3.5">
            {hot.map(({ c }) => (
              <li key={c.propKey} className="text-[15px] leading-[21px] text-[var(--fg-muted)]">
                <div className="text-[16px] font-bold text-[var(--fg)]">{c.player}</div>
                <PickWords pick={c} className="block" />
                <div className="text-[var(--fg-dim)]">
                  {didWords(c)}, but priced at {inHundred(countedOf(c), bars.trio)} in 100
                </div>
              </li>
            ))}
          </ul>
        </Fold>
      ) : null}
      <Fold title="How the desk is doing">
        <div className="max-w-[62ch] space-y-2.5 text-[15px] leading-relaxed text-[var(--fg-muted)]">
          <p>{scoreWords(day.record, day.leanRecord)}</p>
          {evening ? <p>{evening}</p> : null}
        </div>
      </Fold>
    </>
  );
}

/** Three lines for someone new. Dismissed for good with one tap. */
function Welcome() {
  const [seen, setSeen, hydrated] = useStored<boolean>(WELCOME_KEY, false);
  if (!hydrated || seen) return null;
  return (
    <Note title="New here?" onClose={() => setSeen(true)}>
      <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-[15px] leading-[21px] text-[var(--fg-muted)] marker:text-[var(--fg-dim)]">
        <li>The desk works out from the sportsbooks&apos; prices how often each pick should hit, and shows what&apos;s worth playing.</li>
        <li>Open the app from here and enter the same picks yourself. This page never enters anything.</li>
        <li>Then tap &ldquo;I played it&rdquo;, and it keeps score for you.</li>
      </ol>
      <p className="mt-2 text-[15px] leading-[21px] text-[var(--fg-muted)]">
        Most of the day there&apos;s nothing good. It mostly shows up in the last hour and a half before games.{" "}
        <Link className="link" href="/guide">
          How it works
        </Link>
      </p>
    </Note>
  );
}
