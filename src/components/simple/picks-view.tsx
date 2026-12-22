"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { OtherAppsNote } from "@/components/apps/apps-view";
import { SinceLastVisit } from "@/components/board/since-last-visit";
import { AnswerCard } from "@/components/simple/answer-card";
import { GamePicks } from "@/components/simple/game-picks";
import { DiscountHint } from "@/components/research/discount-check";
import { Discounts, DiscountToPlay } from "@/components/research/discounts";
import { Checking, Heading, LabelKey, LookUpBox, Panel } from "@/components/simple/parts";
import { PickWords } from "@/components/simple/pick-row";
import { UndoBar, type Undoable } from "@/components/ui/undo-bar";
import { candidateSlipLeg } from "@/lib/client/candidates";
import { useSlip } from "@/lib/client/desk";
import { useDeskLines } from "@/lib/client/desk-lines";
import { usePickOfDay } from "@/lib/client/pick-of-day";
import { useStored } from "@/lib/client/store";
import { useTonight } from "@/lib/client/tonight";
import { isTacoTuesday } from "@/lib/discount";
import { countedOf, type ScoredPick } from "@/lib/pick";
import { byGame, didWords, eveningScore, inHundred, judgeAll, needInHundred, scoreWords, tally, tempting } from "@/lib/plain";

/** Kept on this device only: each device gets the welcome once. */
const WELCOME_KEY = "desk.intro.simple.v1";

/** The Simple view's home: what to play right now, what to skip, and why. */
export function PicksView() {
  const desk = useDeskLines();
  const { payouts, candidates, bars, now, ready, cheat, lines } = desk;
  const slip = useSlip();
  const [change, setChange] = useState<Undoable | null>(null);
  const forget = useCallback(() => setChange(null), []);
  const day = usePickOfDay({
    cheat: cheat.data,
    cheatLoading: cheat.loading,
    payouts,
    candidates,
    boardsReady: lines.boardsReady,
    availability: lines.availability,
    now,
  });

  const { call, inEntry } = useTonight(desk);
  const judged = useMemo(() => judgeAll(candidates, bars, now), [candidates, bars, now]);
  const games = useMemo(() => byGame(judged), [judged]);
  const hot = useMemo(() => tempting(judged, inEntry).slice(0, 3), [judged, inEntry]);
  const counts = tally(judged);
  const tacos = isTacoTuesday(now);
  const seen = cheat.data?.discounts;
  const discounts = { seen, candidates, payouts, settings: desk.settings, now };
  const evening = cheat.data?.pregame && eveningScore(cheat.data.pregame);
  const good = counts.play + counts.check + counts.trio;
  const note = [
    `${good + counts.number + counts.skip} checked`,
    good ? `${good} good` : null,
    counts.number ? `${counts.number} to check in the app` : null,
    counts.sit ? `${counts.sit} may not play` : null,
    counts.unsure ? `${counts.unsure} too early to judge` : null,
  ];

  const fill = (picks: ScoredPick[]) => {
    const before = slip.legs;
    slip.fill(picks.map(candidateSlipLeg));
    setChange({ text: `Put ${picks.length} picks on your slip.`, undo: () => slip.fill(before) });
  };

  return (
    <div className="mx-auto grid max-w-[1120px] gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-6">
        {ready ? (
          <AnswerCard
            call={call}
            desk={desk}
            slip={slip}
            onFill={fill}
            note={<DiscountToPlay {...discounts} also={call.kind === "play" || call.kind === "check"} className="mt-4" />}
          />
        ) : (
          <Checking />
        )}
        <OtherAppsNote desk={desk} />
        {tacos || seen?.list.length ? <Discounts {...discounts} ready={ready} record={cheat.data?.pregame?.discounts} className="px-1 text-[15px]" /> : null}
        <Welcome />
        <SinceLastVisit now={now} plain />
        {ready && games.length ? (
          <section className="space-y-3" aria-labelledby="by-game">
            <Heading note={note.filter(Boolean).join(", ")}>
              <span id="by-game">Every pick, by game</span>
            </Heading>
            <p className="max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">
              Tap a game to see its best picks, and a pick to see why. To make money a pick has to hit about {needInHundred(bars.trio)} times in 100 in a 3-pick, or{" "}
              {needInHundred(bars.need)} in a 2-pick.
            </p>
            <div className="space-y-2.5">
              {games.map((g) => (
                <GamePicks key={g.key} game={g} bars={bars} slip={slip} inEntry={inEntry} />
              ))}
            </div>
          </section>
        ) : null}
      </div>

      <aside className="space-y-4" aria-label="More help">
        <LookUpBox />
        {tacos || seen?.list.length ? null : <DiscountHint now={now} seen={seen} className="px-4" />}
        {ready && hot.length ? (
          <Panel className="px-4 py-3.5">
            <h2 className="text-[15px] font-medium text-[var(--fg)]">Don&apos;t get talked into these</h2>
            <p className="mt-1 text-[14px] leading-relaxed text-[var(--fg-muted)]">
              They&apos;ve hit a lot lately, and the sportsbooks know it. Their prices still don&apos;t make them good bets.
            </p>
            <ul className="mt-3 space-y-3">
              {hot.map(({ c }) => (
                <li key={c.propKey} className="text-[14px] leading-snug text-[var(--fg-muted)]">
                  <div className="font-medium text-[var(--fg)]">{c.player}</div>
                  <PickWords pick={c} className="block" />
                  <div className="mt-0.5 text-[var(--fg-dim)]">
                    {didWords(c)}, but priced at {inHundred(countedOf(c), bars.trio)} in 100
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
        <LabelKey />
        <Panel className="px-4 py-3.5">
          <h2 className="text-[15px] font-medium text-[var(--fg)]">How the desk is doing</h2>
          <p className="mt-1 text-[14px] leading-relaxed text-[var(--fg-muted)]">{scoreWords(day.record, day.leanRecord)}</p>
          {evening ? <p className="mt-2 text-[14px] leading-relaxed text-[var(--fg-muted)]">{evening}</p> : null}
        </Panel>
      </aside>

      {change ? <UndoBar change={change} onClose={forget} /> : null}
    </div>
  );
}

/** Three lines for someone new. Dismissed for good with one tap. */
function Welcome() {
  const [seen, setSeen, hydrated] = useStored<boolean>(WELCOME_KEY, false);
  if (!hydrated || seen) return null;
  return (
    <Panel className="relative px-4 py-4 pr-12 sm:px-6 sm:pr-14" aria-label="Welcome">
      <h2 className="text-[16px] font-semibold text-[var(--fg)]">How this page works</h2>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-[15px] leading-relaxed text-[var(--fg-muted)] marker:text-[var(--fg-dim)]">
        <li>The desk reads what sportsbooks charge on each PrizePicks pick and works out how often it should hit.</li>
        <li>
          It tells you which picks are worth playing and which to skip. Early in the day it&apos;s nearly all skips. Good ones mostly turn up in the last hour and a
          half before games, when the desk checks every few minutes by itself. Good picks, in the menu, lists them all.
        </li>
        <li>When something is worth it, put it on your slip here, then enter the same picks in the PrizePicks app yourself.</li>
      </ol>
      <p className="mt-2.5 text-[14px] text-[var(--fg-muted)]">
        Want every number behind it? Switch to Analysis at the top.{" "}
        <Link className="link" href="/guide">
          More on how it works
        </Link>
      </p>
      <button
        type="button"
        onClick={() => setSeen(true)}
        className="absolute right-2 top-2 flex h-10 w-10 items-center justify-center rounded-lg text-[var(--fg-dim)] hover:bg-[var(--panel-2)] hover:text-[var(--fg)]"
        aria-label="Got it, hide this"
      >
        <X size={18} />
      </button>
    </Panel>
  );
}

