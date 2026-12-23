"use client";

import { useState } from "react";
import { DiscountRules } from "@/components/research/discount-check";
import { Fold, Headline } from "@/components/simple/parts";
import { Did, LastGames } from "@/components/simple/pick-row";
import { PlayedIt } from "@/components/simple/played-it";
import { Buttons, ComesTo, legNote, SmallLeg, Stub, Tear, Ticket, TicketLeg } from "@/components/simple/ticket";
import { Button, buttonVariants } from "@/components/ui/button";
import { copyNow, copyText } from "@/lib/client/copy";
import type { useDeskLines } from "@/lib/client/desk-lines";
import { useOpened } from "@/lib/client/opened";
import { usePlayed } from "@/lib/client/plays";
import type { PickCandidate } from "@/lib/pick";
import { backOnTen, pricedBy, stakeWords, times, togetherWords } from "@/lib/plain";
import { byHandWords, comesTo, leansOn, leaveWords, moreTitle, openWords, playLine, playTitle, type Play, type PlayLeg } from "@/lib/plays";
import { cn } from "@/lib/utils";

type Desk = ReturnType<typeof useDeskLines>;

/**
 * Opens the app the play goes in, with the picks filled in where it can. Where it can't, it copies the first name for the
 * search there, and the next one each time you're back. Nothing for an app that has no address for it.
 */
export function OpenIt({ play, quiet, onOpen, className }: { play: Pick<Play, "app" | "link">; quiet?: boolean; onOpen?: () => void; className?: string }) {
  const [at, setAt] = useState(0);
  const { says, copies } = openWords(play, at);
  const go = () => {
    if (copies) {
      if (!copyNow(copies)) void copyText(copies);
      setAt(at + 1);
    }
    onOpen?.();
  };
  return play.link ? (
    <a href={play.link.url} target="_blank" rel="noreferrer" onClick={go} className={buttonVariants({ variant: quiet ? "secondary" : "default", size: quiet ? "mid" : "big", className: cn("w-full", className) })}>
      {says}
    </a>
  ) : null;
}

/** Whether a player has to be looked up in the app. */
const lookedUp = ({ app, link }: Play, { player }: PlayLeg) => app !== "prizepicks" || !link || link.byHand.includes(player);

/** What "I played it" asks for: a Flex Play pays several ways, so it has no one number to change. */
export const paysOf = ({ entry, pays }: Pick<Play, "entry" | "pays">) => (entry.entryType === "power" ? pays : null);

/** What's behind each pick: why, what the player did lately, and whose prices say so. */
export function Whys({ legs }: { legs: Pick<PlayLeg, "id" | "player" | "why" | "c" | "usual">[] }) {
  return legs.map((l) => (
    <div key={l.id}>
      <h3 className="text-[16px] font-bold text-[var(--fg)]">{l.player}</h3>
      <p className="mt-0.5 max-w-[62ch]">{l.why}</p>
      {l.c ? (
        <>
          <Did pick={l.c} className="mt-1.5 block text-[15px]" />
          <LastGames pick={l.c} />
          {/* A lowered number is priced off the usual one, and says so itself. */}
          {l.usual != null ? null : <p className="mt-1.5 text-[14px] text-[var(--fg-dim)]">Priced by {pricedBy(l.c)}</p>}
        </>
      ) : null}
    </div>
  ));
}

/** The page's answer when there's something to play: the headline, the ticket, and what's behind it. */
export function PlayTop({
  play,
  desk,
  again,
  onFill,
  children,
}: {
  play: Play;
  desk: Desk;
  /** You're in on another one already. */
  again?: boolean;
  /** Puts PrizePicks picks on the slip, in place of what's there. */
  onFill?: (picks: PickCandidate[]) => void;
  /** Goes right under it. */
  children?: React.ReactNode;
}) {
  const { saved, amount, stake, riding, save } = usePlayed(play, desk);
  const { open } = useOpened();
  const { now, settings } = desk;
  const picks = play.kind === "entry" ? play.legs.flatMap((l) => l.c ?? []) : [];
  const together = togetherWords(play.legs.length, play.legs.filter((l) => l.need == null).length);
  const byHand = byHandWords(play);
  return (
    <section aria-labelledby="answer">
      <Headline id="answer" title={playTitle(play, saved != null, again)}>
        {playLine(play, now, saved != null, desk.cheat.again)}
      </Headline>
      <Ticket className="mt-3.5 lg:mt-6">
        <ol>
          {play.legs.map((l) => (
            <TicketLeg key={l.id} leg={l} now={now} standing={!saved} copy={lookedUp(play, l)} />
          ))}
        </ol>
        <Tear />
        <Stub>
          <ComesTo said={comesTo(play)} back={play.back} at={play.mayPayLess ? times(play.pays) : undefined} />
          <Buttons saved={saved != null}>
            <OpenIt play={play} quiet={saved != null} onOpen={() => open(play)} />
            <PlayedIt saved={saved} amount={amount} pays={paysOf(play)} tells={desk.cheat.data?.pregame?.alerts} onSave={save} />
          </Buttons>
        </Stub>
      </Ticket>
      {saved ? null : (
        <p className="mt-3 max-w-[60ch] text-[15px] leading-[21px] text-[var(--fg-muted)]">
          {leaveWords(play)} {byHand}
        </p>
      )}
      <Fold title="Why these, and how much" className="mt-3.5">
        <div className="space-y-5 text-[15px] leading-relaxed text-[var(--fg-muted)]">
          <Whys legs={play.legs} />
          {together ? <p className="max-w-[62ch]">{together}</p> : null}
          {play.mayPayLess ? null : (
            <div>
              <h3 className="text-[16px] font-bold text-[var(--fg)]">How much</h3>
              <p className="mt-0.5 max-w-[62ch]">{stakeWords(stake, riding, settings.bankroll)}</p>
            </div>
          )}
          {play.kind === "discount" ? <DiscountRules payouts={desk.payouts} /> : null}
          {picks.length && onFill ? (
            <Button variant="secondary" size="mid" onClick={() => onFill(picks)}>
              Put them on my slip
            </Button>
          ) : null}
        </div>
      </Fold>
      {children}
    </section>
  );
}

/** Another one to play, after the first. */
export function PlayCard({ play, desk }: { play: Play; desk: Desk }) {
  const { saved, amount, save } = usePlayed(play, desk);
  const { open } = useOpened();
  return (
    <li className="flex flex-col rounded-xl bg-[var(--panel)] px-[18px] pb-[18px] pt-1">
      <ol className="flex-1 divide-y divide-[var(--grid)]">
        {play.legs.map((l) => (
          <li key={l.id} className="py-3">
            <SmallLeg leg={l} now={desk.now} note={legNote(l)} size={21} copy={lookedUp(play, l)} />
          </li>
        ))}
      </ol>
      <div className="space-y-1.5 border-t border-[var(--grid)] pb-3.5 pt-3 text-[15px] leading-[21px] text-[var(--fg-muted)]">
        <p>
          {comesTo(play)} {play.mayPayLess ? "At that, $10 becomes about" : "$10 becomes about"} <strong className="text-[var(--fg)]">{backOnTen(play.back)}</strong> on average.
        </p>
        {saved ? null : (
          <p>
            {leaveWords(play, desk.now)} {byHandWords(play)}
          </p>
        )}
      </div>
      {/* Side by side where the card has the room. */}
      <div className="flex flex-wrap gap-2.5 [&>*]:flex-1 [&>*]:basis-[200px]">
        <OpenIt play={play} quiet onOpen={() => open(play)} />
        <PlayedIt saved={saved} amount={amount} pays={paysOf(play)} tells={desk.cheat.data?.pregame?.alerts} onSave={save} className={saved ? "!basis-full" : "lg:min-h-11"} />
      </div>
    </li>
  );
}

/** The other things to play: open where there's room, or else a tap away. */
export function More({ plays, all, desk, wide }: { plays: Play[]; all: Play[]; desk: Desk; wide: boolean }) {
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
