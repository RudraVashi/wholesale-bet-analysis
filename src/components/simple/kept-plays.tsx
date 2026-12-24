"use client";

import { Check, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Fold } from "@/components/simple/parts";
import { paysOf } from "@/components/simple/play";
import { PlayedIt } from "@/components/simple/played-it";
import { SmallLeg } from "@/components/simple/ticket";
import { Button } from "@/components/ui/button";
import type { Undoable } from "@/components/ui/undo-bar";
import { useLedger } from "@/lib/client/desk";
import type { useDeskLines } from "@/lib/client/desk-lines";
import { useOpened, type Opened } from "@/lib/client/opened";
import { usePlayed } from "@/lib/client/plays";
import { money, timeOfDay } from "@/lib/format";
import { readyToGrade } from "@/lib/grade";
import { samePicks, savedBet, type LedgerBet, type PropRef } from "@/lib/ledger";
import { times } from "@/lib/plain";
import { askLine, askTitle, canAsk, inOnTitle, inOnWords, type KeptPlay, type PlayApp } from "@/lib/plays";
import { cn } from "@/lib/utils";

type Desk = ReturnType<typeof useDeskLines>;

/** What goes over the page is as wide as the answer under it: the first of the two columns on a wide screen. */
const OVER = "mb-5 max-w-[640px] lg:max-w-[calc(40%-14.4px)]";

/** The picks of a play put by, and saying you've played those. `beside`: goes next to the button until you have. */
function Kept({ play, desk, beside, onSave }: { play: KeptPlay; desk: Desk; beside?: React.ReactNode; onSave?: () => void }) {
  const { saved, amount, save } = usePlayed(play, desk);
  const over = play.legs.every((l) => readyToGrade(l, desk.now));
  return (
    <>
      <ol className="divide-y divide-[var(--grid)]">
        {play.legs.map((l) => (
          <li key={l.id} className="py-3">
            <SmallLeg leg={l} now={desk.now} size={21} />
          </li>
        ))}
      </ol>
      <div className="flex gap-2.5">
        <PlayedIt
          saved={saved}
          amount={amount}
          pays={paysOf(play)}
          tells={desk.cheat.data?.pregame?.alerts}
          over={over}
          onSave={(put) => {
            save(put);
            onSave?.();
          }}
          className="flex-1 lg:min-h-11"
        />
        {saved ? null : beside}
      </div>
    </>
  );
}

/** What you're in on that isn't on the page anymore: it still stands, whatever the page says to play now. */
function InOn({ bets }: { bets: LedgerBet[] }) {
  return (
    <Link href="/ledger" className={cn(OVER, "flex min-h-12 items-center gap-2.5 rounded-xl bg-[var(--tint)] px-[18px] py-2.5 text-[16px] font-bold leading-snug text-[var(--tint-fg)] hover:brightness-110")}>
      <Check size={20} className="shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{inOnWords(bets)}</span>
      <span className="num shrink-0 font-semibold">{money(bets.reduce((s, b) => s + b.stake, 0)).replace(/\.00$/, "")}</span>
      <ChevronRight size={20} className="-mr-1 shrink-0" aria-hidden />
    </Link>
  );
}

/**
 * Over the page: the plays you opened in their app that it has moved on from, and what you're in on (`inOn`). Prices
 * move while you're in there, so the button on the page could be for other picks by now: this one is for the ones you
 * opened. `showing`: what's on the pages now.
 */
export function YourPlays({ desk, showing, inOn, onChange }: { desk: Desk; showing: PropRef[][]; inOn: LedgerBet[]; onChange: (c: Undoable) => void }) {
  const { opened, add, drop } = useOpened();
  const { bets } = useLedger();
  // Answered on this visit: it stays, to say so and to take it back.
  const [answered, setAnswered] = useState<string[]>([]);
  const ask = opened.filter(
    ({ at, play }) => canAsk(play, desk.now) && !showing.some((s) => samePicks(s, play.legs)) && (answered.includes(at) || !savedBet(bets, play.legs)),
  );
  const no = (o: Opened) => {
    drop(o);
    onChange({ text: "Left out of your results.", undo: () => add(o) });
  };
  const rest = inOn.filter((b) => !ask.some(({ play }) => savedBet([b], play.legs)));
  const boxes = ask.map((o) => {
    const { play, at } = o;
    const title = savedBet(bets, play.legs) ? inOnTitle(play) : askTitle(play);
    return (
      <section key={at} aria-label={title} className={cn(OVER, "rounded-xl bg-[var(--panel)] px-[18px] pb-[18px] pt-4")}>
        <h2 className="heading">{title}</h2>
        <p className="mt-0.5 text-[15px] leading-[21px] text-[var(--fg-muted)]">{askLine(at, desk.now)}</p>
        <Kept
          play={play}
          desk={desk}
          onSave={() => setAnswered((a) => [...a, at])}
          beside={
            <Button variant="ghost" size="mid" className="shrink-0 px-5" onClick={() => no(o)}>
              No
            </Button>
          }
        />
      </section>
    );
  });
  return (
    <>
      {boxes}
      {rest.length ? <InOn bets={rest} /> : null}
    </>
  );
}

/** What the alerts on your phone said to play today: most are gone from the page by the time you're back from the app. */
export function SentToday({ desk, app }: { desk: Desk; app: PlayApp }) {
  const sent = (desk.cheat.data?.pregame?.sent ?? []).filter((s) => s.play.app === app);
  if (!sent.length) return null;
  return (
    <Fold title="Sent to your phone today" note={String(sent.length)}>
      <p className="max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">
        If you played one, say so here. Don&apos;t play one from this list now: the numbers may have changed since.
      </p>
      <ul className="mt-3 space-y-3">
        {[...sent].reverse().map(({ at, play }) => (
          <li key={at + play.legs.map((l) => l.id).join()} className="rounded-xl bg-[var(--panel)] px-[18px] pb-[18px] pt-3.5">
            <p className="text-[14px] leading-5 text-[var(--fg-dim)]">
              Sent at {timeOfDay(at)}. {play.entry.picks === 2 ? "Both" : `All ${play.entry.picks}`} hitting pays {app === "prizepicks" ? "" : "about "}
              {times(play.pays)}.
            </p>
            <Kept play={play} desk={desk} />
          </li>
        ))}
      </ul>
    </Fold>
  );
}
