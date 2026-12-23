"use client";

import { Lock } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { useWide } from "@/components/layout/head-slot";
import { BuildForMe } from "@/components/simple/build-for-me";
import { EntryChoice } from "@/components/simple/entry-choice";
import { COLUMNS, Fold, Headline, Nearest, RowButton } from "@/components/simple/parts";
import { FIELD } from "@/components/simple/payout-check";
import { OpenIt, Whys } from "@/components/simple/play";
import { PlayedIt } from "@/components/simple/played-it";
import { RemovePick, SlipChecks } from "@/components/simple/slip-checks";
import { SlipScore } from "@/components/simple/slip-score";
import { Buttons, ComesTo, SmallLeg, Strip, Stub, Tear, Ticket } from "@/components/simple/ticket";
import { buttonVariants } from "@/components/ui/button";
import { UndoBar } from "@/components/ui/undo-bar";
import { useLedger } from "@/lib/client/desk";
import { usePrizePlays } from "@/lib/client/plays";
import { useSlipDesk, type SlipDesk } from "@/lib/client/slip-desk";
import { oneTeam } from "@/lib/entry-builder";
import { barIn, inEntryWords, inHundred, judge, marginFor, payWords, pressWord, slipCall, stakeWords, times, topPayout, whyVerdict, wholeDollars, worthAt, type Bars } from "@/lib/plain";
import { byHandWords, comesTo, leaveWords, usualStake } from "@/lib/plays";
import type { EntryEval } from "@/lib/pricing/pickem";
import { lineupLink } from "@/lib/readings";
import { legNews } from "@/lib/slip-check";

/** Whether the slip is worth playing, and the entry that answer is for. */
function answerOf({ board: { bars }, legs, probs, settings, check, shown, atShown, selected, ranked, slip, saved, savedAs }: SlipDesk) {
  const power = ranked.find((r) => r.entry.entryType === "power") ?? null;
  const alts = legs.some((l) => l.leg.tier !== "standard");
  // Anything not known to pay the normal rate.
  const odd = legs.filter((l) => l.leg.tier !== "standard" || l.line.price?.adjusted !== false).length;
  // One number to read off the app, so a slip with those is judged as a Power Play.
  const entry: EntryEval | null = savedAs ?? (odd > 0 ? (atShown ?? power ?? selected) : selected);
  const asShown = !saved && odd > 0 && atShown != null;
  const need = entry ? barIn(entry.entry, bars) : bars.need;
  const stops = check.flagged.filter((c) => c.level === "stop");
  const call = slipCall({
    picks: legs.length,
    saved: saved != null,
    fix: stops.length ? { picks: stops.length, numbers: stops.every((c) => c.findings.every((f) => f.level !== "stop" || f.kind === "moved")) } : null,
    oneTeam: oneTeam(slip.legs),
    entry,
    chances: probs,
    need,
    shown: asShown ? shown : null,
    odd,
    alts,
    changed: check.flagged.filter((c) => c.findings.some((f) => f.kind === "old_line" && f.level === "look")).length,
    minEv: marginFor(legs.length, settings.minEv),
  });
  return { call, entry, asShown, odd, need };
}

/** The slip in plain words: is it worth playing, what to fix first, and how it did. */
export function SimpleSlip() {
  const desk = useSlipDesk();
  const { slip, anyStarted, change } = desk;
  const [said, setSaid] = useState<string | null>(null);
  if (!slip.hydrated) return null;
  const then = <A extends unknown[]>(fn: (...args: A) => void) => (...args: A) => {
    setSaid(null);
    fn(...args);
  };
  const Page = slip.legs.length === 0 ? Empty : anyStarted ? Started : Before;
  return (
    <>
      <Page desk={desk} said={said ? <Said>{said}</Said> : null} then={then} build={<BuildForMe desk={desk} onBuilt={setSaid} />} />
      {change ? <UndoBar change={change} onClose={desk.forget} /> : null}
    </>
  );
}

interface PageProps {
  desk: SlipDesk;
  /** What was just done to the slip. */
  said: React.ReactNode;
  /** Does something to it, and takes that down. */
  then: <A extends unknown[]>(fn: (...args: A) => void) => (...args: A) => void;
  build: React.ReactNode;
}

const Said = ({ children }: { children: React.ReactNode }) => (
  <p role="status" className="mt-3 max-w-[60ch] rounded-lg bg-[var(--tint)] px-4 py-3 text-[15px] leading-[21px]">
    {children}
  </p>
);

function Empty({ said, build }: PageProps) {
  return (
    <div className={COLUMNS}>
      <div>
        <Headline title="Your slip is empty">Put picks on it, and the desk says whether they&apos;re worth playing together.</Headline>
        {said}
        <Link href="/" className={buttonVariants({ size: "big", className: "mt-4 w-full sm:w-auto" })}>
          See today&apos;s picks
        </Link>
      </div>
      <Nearest title="Build one for me" note="It takes the likeliest picks the desk can judge. That doesn't make them good, so read the answer before you play.">
        <div className="px-4 pb-5 pt-2 lg:px-5">{build}</div>
      </Nearest>
    </div>
  );
}

/** Once its games have started: how it's doing. */
function Started({ desk, said, then, build }: PageProps) {
  const { check, allStarted, graded, slip, saved } = desk;
  const news = !allStarted && check.flagged.some((c) => c.findings.some((f) => f.kind === "sits"));
  const finished = slip.legs.filter((l) => graded.grades[l.id]).length;
  return (
    <div className={COLUMNS}>
      <SlipScore desk={desk} said={said} onClear={then(desk.clearAll)} />
      <div className="self-start border-b border-[var(--grid)]">
        {news ? <SlipChecks desk={desk} open then={then} /> : null}
        <Fold title="Build a new slip for me">{build}</Fold>
        {finished > 0 && finished < slip.legs.length && !saved ? <RowButton onClick={then(desk.clearFinished)}>Take off the finished picks</RowButton> : null}
        {finished < slip.legs.length ? <RowButton onClick={then(desk.clearAll)}>Clear this slip</RowButton> : null}
      </div>
    </div>
  );
}

/** Before its games: whether to play it. */
function Before({ desk, said, then, build }: PageProps) {
  const { board, legs, now, ready, saved, settings } = desk;
  const { bets } = useLedger();
  const { plays } = usePrizePlays(board);
  const wide = useWide();
  const answer = answerOf(desk);
  const { call, entry, asShown, odd, need } = answer;
  const { verdict } = call;

  const link = lineupLink(legs.map((l) => l.leg));
  const play = entry && {
    app: "prizepicks" as const,
    legs: legs.map((l) => l.leg),
    entry: entry.entry,
    all: entry.pAll,
    wins: entry.pProfit,
    pays: topPayout(entry.entry),
    // A Flex Play pays several ways, so any cut is one too many.
    least: entry.entry.entryType === "power" ? worthAt(entry.pAll, marginFor(legs.length, settings.minEv)) : topPayout(entry.entry),
    link: link && { url: link.url, byHand: link.missing.map((l) => l.player) },
  };
  const go = verdict === "play" || verdict === "check";
  const stake = entry && verdict === "play" ? wholeDollars(desk.stakeFor(entry)) : 0;
  const [better] = plays;

  return (
    <div className={COLUMNS}>
      <section aria-labelledby="slip-answer">
        {ready ? (
          <Headline id="slip-answer" title={call.title}>
            {call.why}
          </Headline>
        ) : (
          <Headline id="slip-answer" title="Checking your slip\u2026">
            Reading prices, numbers and injury reports.
          </Headline>
        )}
        {said}
        <Ticket className="mt-3.5 lg:mt-6" aria-label="Your slip">
          <Strip Icon={Lock}>{saved ? "You keep the numbers you took" : "Your sides stay as you took them"}</Strip>
          <ol>
            {legs.map((l) => (
              <li key={l.leg.id} className="mx-[18px] border-t border-[var(--grid)] py-[13px] first:border-t-0 lg:mx-[26px] lg:py-4">
                <SmallLeg
                  leg={{ ...l.leg, press: pressWord(l.leg.side) }}
                  now={now}
                  note={ready ? <Note desk={desk} l={l} need={need} /> : null}
                  end={saved ? null : <RemovePick player={l.leg.player} onClick={() => then(desk.takeOut)(l.leg)} />}
                />
              </li>
            ))}
          </ol>
          {ready ? (
            <>
              <Tear />
              <Stub>
                {play ? (
                  <>
                    {odd > 0 && !saved && (verdict === "check" || asShown) ? <PayoutBox desk={desk} n={legs.length} usual={play.pays} /> : null}
                    {odd === 0 && !saved ? <EntryChoice desk={desk} /> : null}
                    <ComesTo said={comesTo(play)} back={entry.expectedReturn} at={odd > 0 && !asShown && !saved ? times(play.pays) : undefined} />
                  </>
                ) : null}
                <Buttons saved={saved != null}>
                  {go && play ? <OpenIt play={play} /> : null}
                  {verdict === "no" || verdict === "even" || verdict === "one" ? (
                    <Link href="/" className={buttonVariants({ size: "big", className: "w-full" })}>
                      {better ? `Show me a better ${better.legs.length === 2 ? "pair" : "one"}` : "See today's picks"}
                    </Link>
                  ) : null}
                  {play ? (
                    <PlayedIt
                      saved={saved}
                      amount={usualStake(bets, stake)}
                      pays={play.entry.entryType === "power" ? play.pays : null}
                      word={go ? "I played it" : "I already played it"}
                      tells={board.cheat.data?.pregame?.alerts}
                      onSave={(amount) => desk.logEntry(entry!, amount, asShown)}
                    />
                  ) : null}
                </Buttons>
              </Stub>
            </>
          ) : null}
        </Ticket>
        {ready && go && play ? (
          <p className="mt-3 max-w-[60ch] text-[15px] leading-[21px] text-[var(--fg-muted)]">
            {verdict === "play" ? leaveWords(play) : null} {byHandWords(play)}
          </p>
        ) : null}
      </section>

      <div className="self-start border-b border-[var(--grid)]">
        <SlipChecks desk={desk} open={wide || verdict === "fix"} then={then} />
        {ready ? (
          <Fold title={verdict === "play" ? "Why these, and how much" : "Why"} open={wide}>
            <div className="space-y-5 text-[15px] leading-relaxed text-[var(--fg-muted)]">
              <Whys legs={legs.map((l) => ({ id: l.leg.id, player: l.leg.player, why: whyOf(l, desk, go ? entry : null, board.bars), c: l.pick }))} />
              {entry ? (
                <p className="max-w-[62ch]">
                  {payWords(entry.entry)}
                  {desk.hits ? " Picks from the same game are counted together." : ""}
                </p>
              ) : null}
              {verdict === "play" ? (
                <div>
                  <h3 className="text-[16px] font-bold text-[var(--fg)]">How much</h3>
                  <p className="mt-0.5 max-w-[62ch]">{stakeWords(stake, desk.riding, settings.bankroll)}</p>
                </div>
              ) : null}
            </div>
          </Fold>
        ) : null}
        <Fold title={saved ? "Build a new slip for me" : "Build a slip for me"}>{build}</Fold>
        <RowButton onClick={then(desk.clearAll)}>Clear this slip</RowButton>
      </div>
    </div>
  );
}

/** How often it hits now, and what became of it since. */
function Note({ desk: { check }, l: { leg, counted }, need }: { desk: SlipDesk; l: SlipDesk["legs"][number]; need: number }) {
  const found = check.legs.get(leg.id);
  const news = found && legNews(found);
  const kind = leg.tier === "standard" ? null : leg.tier === "goblin" ? "A goblin, so it pays less" : "A demon, so it pays more";
  return (
    <>
      <strong>{inHundred(counted, need)} in 100</strong>
      {[kind, news].map((s) => (s ? `. ${s}` : ""))}
    </>
  );
}

/** Why a pick is worth playing here, or isn't. `entry`: the one it's worth playing in. */
function whyOf({ leg, pick, line, counted }: SlipDesk["legs"][number], { now }: SlipDesk, entry: EntryEval | null, bars: Bars): string {
  if (pick) {
    const judged = judge(pick, bars, now);
    return (entry && inEntryWords(judged, entry.entry, bars, "on this slip")?.why) ?? whyVerdict(judged, bars);
  }
  if (leg.tier === "standard") return "The desk has no price for this number right now, so it's going by the one from when you took it.";
  return `${leg.tier === "goblin" ? "A goblin: easier to hit, and it pays less" : "A demon: harder to hit, and it pays more"} than a normal pick.${
    line.price ? ` The sportsbooks' prices say it hits about ${inHundred(counted)} times in 100.` : ""
  }`;
}

/** The one number only the app knows. `usual`: what it mostly is, or a little less on picks like these. */
function PayoutBox({ desk, n, usual }: { desk: SlipDesk; n: number; usual: number }) {
  const id = useId();
  return (
    <div className="rounded-lg bg-[var(--panel-2)] px-4 py-3">
      <label htmlFor={id} className="text-[16px] font-bold leading-[21px]">
        What does the app pay for {n === 2 ? "both" : `all ${n}`} hitting?
      </label>
      <div className="mt-2 flex items-center gap-2 text-[16px] text-[var(--fg-muted)]">
        <input id={id} className={`${FIELD} w-24`} inputMode="decimal" autoComplete="off" placeholder={String(usual - 0.5)} value={desk.shownRaw} onChange={(e) => desk.setShownRaw(e.target.value)} />
        times your money
      </div>
    </div>
  );
}
