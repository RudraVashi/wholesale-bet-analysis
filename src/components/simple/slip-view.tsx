"use client";

import { ChevronRight, CircleAlert, CircleCheck, CircleMinus, CirclePlus, CircleX, Clock3, Ticket, Trash2, Wand2, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { Heading, Panel } from "@/components/simple/parts";
import { PickWords } from "@/components/simple/pick-row";
import { ChanceMeter, VerdictChip } from "@/components/simple/verdict";
import { BeforeYouPlay } from "@/components/slip/before-you-play";
import { SlipResults } from "@/components/slip/slip-results";
import { Button, buttonVariants } from "@/components/ui/button";
import { ResultBadge } from "@/components/ui/result-badge";
import { UndoBar } from "@/components/ui/undo-bar";
import { MAX_LEGS } from "@/lib/client/desk";
import { useSlipDesk, type SlipDesk } from "@/lib/client/slip-desk";
import { oneTeam } from "@/lib/entry-builder";
import { money, startTime } from "@/lib/format";
import {
  atLeast,
  barsFrom,
  buildWords,
  entryTitle,
  inEntryWords,
  judge,
  marginFor,
  overTime,
  payWords,
  skipIf,
  slipCall,
  sportName,
  times,
  topPayout,
  wholeDollars,
  whyVerdict,
  winWords,
  worthAt,
  type Bars,
  type SlipVerdict,
} from "@/lib/plain";
import { entryKey, findEntry, type EntryEval } from "@/lib/pricing/pickem";
import type { PayoutEntry } from "@/lib/types";
import { cn } from "@/lib/utils";

const LOOK: Record<SlipVerdict, { Icon: LucideIcon; color: string }> = {
  play: { Icon: CircleCheck, color: "var(--good)" },
  check: { Icon: CircleAlert, color: "var(--warn)" },
  fix: { Icon: CircleAlert, color: "var(--warn)" },
  even: { Icon: CircleMinus, color: "var(--fg-muted)" },
  no: { Icon: CircleX, color: "var(--neg)" },
  one: { Icon: CirclePlus, color: "var(--fg-muted)" },
  started: { Icon: Clock3, color: "var(--fg-muted)" },
  in: { Icon: Ticket, color: "var(--accent)" },
};

/** Whether the slip is worth playing, and the entry that answer is for. */
function answerOf({ legs, stage, settings, check, shown, atShown, selected, ranked, slip }: SlipDesk) {
  const power = ranked.find((r) => r.entry.entryType === "power") ?? null;
  const alts = legs.some((l) => l.leg.tier !== "standard");
  // Anything not known to pay the normal rate.
  const odd = legs.filter((l) => l.leg.tier !== "standard" || l.line.price?.adjusted !== false).length;
  // One number to read off the app, so a slip with those is judged as a Power Play.
  const entry: EntryEval | null = odd > 0 ? (atShown ?? power ?? selected) : selected;
  const asShown = odd > 0 && atShown != null;
  const call = slipCall({
    picks: legs.length,
    stage,
    fix: check.level === "stop" ? check.headline : null,
    oneTeam: oneTeam(slip.legs),
    entry,
    shown: asShown ? shown : null,
    odd,
    alts,
    changed: check.flagged.filter((c) => c.findings.some((f) => f.kind === "old_line" && f.level === "look")).length,
    minEv: marginFor(legs.length, settings.minEv),
  });
  return { call, entry, asShown, odd, alts };
}

/** The slip in plain words: is it worth playing, what to fix first, how much, and how it did. */
export function SimpleSlip() {
  const desk = useSlipDesk();
  const { slip, legs, now, ready, stage, anyStarted, allStarted, graded, payouts, settings } = desk;
  const [said, setSaid] = useState<string | null>(null);
  const bars = barsFrom(payouts, settings.minEdge, settings.minEv);
  // What each pick needs in an entry this size, all of them hitting.
  const need = findEntry(payouts, `power-${legs.length}`)?.breakEven ?? bars.trio;
  const answer = answerOf(desk);
  const { verdict } = answer.call;
  // Worth playing as a whole, so a pick a little short by itself isn't one to skip.
  const worth = verdict === "play" || (verdict === "check" && !answer.alts) ? answer.entry?.entry : undefined;
  // "Nothing to fix" right under "Don't play this one" mustn't read as a go-ahead.
  const losing =
    stage === "before" && !desk.check.flagged.length && (verdict === "no" || verdict === "even")
      ? "That only means no surprises. The slip still isn't worth playing."
      : null;

  if (!slip.hydrated) return null;
  const then = <A extends unknown[]>(fn: (...args: A) => void) => (...args: A) => {
    setSaid(null);
    fn(...args);
  };

  return (
    <div className="mx-auto grid max-w-[1120px] gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-5">
        {legs.length === 0 ? (
          <Panel className="px-4 py-5 sm:px-6">
            <h1 className="text-[24px] font-semibold leading-tight text-[var(--fg)]">Your slip is empty</h1>
            <p className="mt-1.5 max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">
              Put picks on it and the desk tells you whether they&apos;re worth playing together, and how much to put on them.
            </p>
            <Link href="/" className={buttonVariants({ className: "mt-4 h-10" })}>
              See today&apos;s picks
            </Link>
          </Panel>
        ) : anyStarted ? null : (
          <Answer desk={desk} answer={answer} onLogged={(amount) => setSaid(`Saved: ${money(amount)} on this entry. Now enter the same picks in the PrizePicks app; nothing is placed from here.`)} />
        )}

        {said ? (
          <p role="status" className="rounded-xl bg-[var(--accent)]/12 px-4 py-3 text-[15px] leading-relaxed text-[var(--fg)]">
            {said}
          </p>
        ) : null}

        {anyStarted ? (
          <SlipResults
            plain
            legs={slip.legs}
            grades={graded.grades}
            due={graded.due}
            running={graded.running}
            check={graded.check}
            onCheck={graded.checkNow}
            payouts={payouts}
            now={now}
            preferredEntry={desk.chosenEntry || (desk.selected ? entryKey(desk.selected.entry) : null)}
            logged={desk.logged}
            onLog={(key, amount, results, paid) => {
              if (desk.logResult(key, amount, results, paid)) setSaid(`Saved to your results: ${money(amount)} on this entry.`);
            }}
            onClearFinished={then(desk.clearFinished)}
            onClearAll={then(desk.clearAll)}
          />
        ) : null}

        {legs.length > 0 && now > 0 && !allStarted ? (
          <BeforeYouPlay
            plain
            check={desk.check}
            lines={desk.lineOf}
            swaps={desk.swaps}
            ready={ready}
            checking={desk.checking}
            checkedAt={desk.checkedAt}
            losing={losing}
            injuriesAsOf={desk.lines.availability.asOf}
            linesAsOf={stage === "logged" ? null : desk.linesAsOf}
            onCheck={desk.checkAgain}
            onUse={then(desk.putIn)}
            onRemove={then(desk.takeOut)}
          />
        ) : null}

        {legs.length ? (
          <section aria-labelledby="slip-picks" className="space-y-3">
            <Heading
              note={
                <Button variant="ghost" size="sm" className="-mr-2 h-9 px-2 text-[13px]" onClick={then(desk.clearAll)}>
                  Clear all
                </Button>
              }
            >
              <span id="slip-picks">
                Picks on this slip ({legs.length} of {MAX_LEGS})
              </span>
            </Heading>
            <ul className="space-y-2.5">
              {legs.map((l) => (
                <SlipPick key={l.leg.id} l={l} desk={desk} bars={bars} need={need} worth={worth} onRemove={then(desk.takeOut)} />
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      <aside className="space-y-4" aria-label="Build a slip">
        <BuildForMe desk={desk} onBuilt={setSaid} />
        <p className="px-1 text-[13px] leading-relaxed text-[var(--fg-dim)]">
          The desk places nothing. Enter the picks in the PrizePicks app yourself, and save what you played here so it can keep score.
        </p>
      </aside>

      {desk.change ? <UndoBar change={desk.change} onClose={desk.forget} /> : null}
    </div>
  );
}

/** Is it worth playing? With the payout box when only the app can say, and what to put on it. */
function Answer({
  desk,
  answer: { call, entry, asShown, odd, alts },
  onLogged,
}: {
  desk: SlipDesk;
  answer: ReturnType<typeof answerOf>;
  onLogged: (amount: number) => void;
}) {
  const { legs, stage, ready, settings, ranked } = desk;
  const { Icon, color } = LOOK[call.verdict];
  const judged = entry != null && stage === "before";
  const stake = entry && call.verdict === "play" ? wholeDollars(desk.stakeFor(entry)) : 0;

  if (!ready && stage === "before") {
    return (
      <Panel className="px-4 py-5 sm:px-6" role="status">
        <h1 className="text-[24px] font-semibold leading-tight text-[var(--fg)]">Checking your slip…</h1>
        <p className="mt-1.5 text-[15px] text-[var(--fg-muted)]">Reading prices, lines and injury reports.</p>
      </Panel>
    );
  }
  return (
    <Panel aria-labelledby="slip-answer" className="px-4 py-5 sm:px-6">
      <div className="flex items-start gap-3.5">
        <Icon size={28} strokeWidth={2} className="mt-0.5 shrink-0" style={{ color }} aria-hidden />
        <div className="min-w-0">
          <h1 id="slip-answer" className="text-balance text-[24px] font-semibold leading-tight text-[var(--fg)]">
            {call.title}
          </h1>
          <p className="mt-1.5 max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">{call.why}</p>
        </div>
      </div>

      {judged && odd > 0 && (call.verdict === "check" || asShown) ? <PayoutBox desk={desk} entry={entry} /> : null}
      {judged && odd === 0 && ranked.length > 1 ? <EntryChoice desk={desk} /> : null}

      {judged ? (
        <dl className="mt-4 grid gap-x-5 gap-y-2.5 text-[15px] leading-relaxed sm:grid-cols-[auto_minmax(0,1fr)]">
          {odd === 0 ? (
            <Row term="Pays">
              {payWords(entry.entry)}
              {call.verdict === "play" ? ` ${skipIf(entry.entry, entry.pAll, marginFor(legs.length, settings.minEv))}` : ""}
            </Row>
          ) : null}
          <Row term="Chances">
            {winWords(entry)}
            {desk.hits ? " Picks from the same game are counted together." : ""}
          </Row>
          {odd === 0 || asShown ? (
            <Row term="Worth it?">{overTime(entry.expectedReturn)}</Row>
          ) : call.verdict === "check" ? (
            <Row term="Worth it?">
              Only if the app shows {atLeast(worthAt(entry.pAll, marginFor(legs.length, settings.minEv)))} or more for {legs.length === 2 ? "both" : `all ${legs.length}`} hitting
              {alts ? "" : ` (normal is ${times(topPayout(entry.entry))})`}.
            </Row>
          ) : (
            <Row term="Worth it?">{overTime(entry.expectedReturn)} That&apos;s at the normal payout.</Row>
          )}
          {call.verdict === "play" ? (
            <Row term="How much">
              {desk.riding > 0 && stake < 1
                ? `You already have ${money(desk.riding, 0)} on these games, and that's enough on them.`
                : stake < 1
                  ? `Less than $1 on a ${money(settings.bankroll, 0)} budget, so it's hardly worth the trouble.`
                  : `${money(stake, 0)} or less, going by the ${money(settings.bankroll, 0)} budget in Settings${desk.riding > 0 ? ` and the ${money(desk.riding, 0)} you already have on these games` : ""}.`}
            </Row>
          ) : null}
        </dl>
      ) : null}

      {judged ? (
        <PlayedIt
          suggested={stake}
          eager={call.verdict === "play"}
          already={call.verdict === "fix"}
          title={entryTitle(entry.entry)}
          onLog={(amount) => {
            if (desk.logEntry(entry, amount, asShown)) onLogged(amount);
          }}
        />
      ) : null}
    </Panel>
  );
}

function Row({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="sm:contents">
      <dt className="text-[13px] text-[var(--fg-dim)] sm:pt-0.5 sm:text-[14px]">{term}</dt>
      <dd className="max-w-[62ch] text-[var(--fg-muted)]">{children}</dd>
    </div>
  );
}

const FIELD =
  "h-11 w-24 rounded-lg bg-[var(--panel-3)] px-3 text-[16px] tabular-nums text-[var(--fg)] placeholder:text-[var(--fg-dim)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]";

/** The one number only the app knows. */
function PayoutBox({ desk, entry }: { desk: SlipDesk; entry: EntryEval }) {
  const id = useId();
  const n = entry.entry.picks;
  return (
    <div className="mt-4 rounded-lg bg-[var(--panel-2)] px-4 py-3.5">
      <label htmlFor={id} className="text-[15px] font-medium text-[var(--fg)]">
        What does the app show for {n === 2 ? "both" : `all ${n}`} hitting?
      </label>
      <div className="mt-2 flex items-center gap-2 text-[16px] text-[var(--fg-muted)]">
        <input id={id} className={FIELD} inputMode="decimal" placeholder="2.5" value={desk.shownRaw} onChange={(e) => desk.setShownRaw(e.target.value)} />
        times your money
      </div>
    </div>
  );
}

/** Power or Flex, the choice the app gives, with the better one picked. */
function EntryChoice({ desk }: { desk: SlipDesk }) {
  const best = desk.best ? entryKey(desk.best.entry) : null;
  const on = desk.selected ? entryKey(desk.selected.entry) : null;
  return (
    <div role="group" aria-label="How to enter it" className="mt-4 flex flex-wrap gap-2">
      {[...desk.ranked]
        .sort((a, b) => b.entry.entryType.localeCompare(a.entry.entryType))
        .map((r) => {
          const key = entryKey(r.entry);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on === key}
              onClick={() => desk.choose(key)}
              className={cn(
                "h-10 rounded-lg px-3.5 text-[15px] transition-colors",
                on === key ? "bg-[var(--panel-3)] font-medium text-[var(--fg)] ring-1 ring-inset ring-[var(--fg-dim)]" : "bg-[var(--panel-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]",
              )}
            >
              {entryTitle(r.entry)}
              {best === key ? <span className="ml-2 text-[13px] font-normal text-[var(--fg-dim)]">better here</span> : null}
            </button>
          );
        })}
    </div>
  );
}

/** Saving what was played, so the desk can keep score. Out of the way when it isn't worth playing. */
function PlayedIt({
  suggested,
  eager,
  already,
  title,
  onLog,
}: {
  suggested: number;
  eager: boolean;
  /** Something on it has changed, which only matters if it isn't in yet. */
  already: boolean;
  title: string;
  onLog: (amount: number) => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const raw = typed ?? (suggested >= 1 ? String(suggested) : "");
  const amount = Number(raw);
  return (
    <details className="group/played mt-5 border-t border-[var(--grid)] pt-4" open={eager}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[15px] text-[var(--fg-muted)] hover:text-[var(--fg)] [&::-webkit-details-marker]:hidden">
        <ChevronRight size={16} className="shrink-0 text-[var(--fg-dim)] transition-transform group-open/played:rotate-90" aria-hidden />
        {eager ? "Played it? Save it here" : already ? "Already played it? Save it here" : "Played it anyway? Save it here"}
      </summary>
      <form
        className="mt-3 flex flex-wrap items-center gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (amount > 0) onLog(amount);
        }}
      >
        <label htmlFor={id} className="text-[15px] text-[var(--fg-muted)]">
          Amount, $
        </label>
        <input id={id} className={FIELD} type="number" min={0} step="1" inputMode="decimal" placeholder="10" value={raw} onChange={(e) => setTyped(e.target.value)} />
        <Button type="submit" variant={eager ? "default" : "secondary"} className="h-11" disabled={!(amount > 0)}>
          I played this
        </Button>
        <span className="basis-full text-[13px] text-[var(--fg-dim)]">Saved as a {title}. It scores itself after the games.</span>
      </form>
    </details>
  );
}

function SlipPick({
  l,
  desk,
  bars,
  need,
  worth,
  onRemove,
}: {
  l: SlipDesk["legs"][number];
  desk: SlipDesk;
  bars: Bars;
  need: number;
  /** The entry, when the slip is worth playing as one. */
  worth?: PayoutEntry;
  onRemove: (leg: SlipDesk["legs"][number]["leg"]) => void;
}) {
  const { leg, line, pick, counted } = l;
  const { now, graded, ready } = desk;
  const started = desk.isStarted(leg);
  const grade = graded.grades[leg.id];
  const alt = leg.tier !== "standard";
  const judged = pick && now > 0 ? judge(pick, bars, now) : null;
  const together = judged && worth ? inEntryWords(judged, worth, bars, "on this slip") : null;
  const why = started
    ? null
    : judged
      ? (together?.why ?? whyVerdict(judged, bars))
      : alt
        ? `${leg.tier === "goblin" ? "A goblin: easier to hit, and it pays less" : "A demon: harder to hit, and it pays more"} than a normal pick.${line.price ? ` The sportsbooks' prices say it hits about ${Math.round(counted * 100)} times in 100.` : ""}`
        : "The desk has no price for this number right now, so it's going by the one from when you added it.";
  return (
    <li className="rounded-xl bg-[var(--panel)] px-4 py-3.5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[16px] font-medium leading-snug text-[var(--fg)]">{leg.player}</div>
          <PickWords pick={leg} className="block text-[15px] leading-snug text-[var(--fg-muted)]" />
          <div className="mt-0.5 text-[13px] text-[var(--fg-dim)]">
            {leg.team && leg.opponent ? `${leg.team} vs ${leg.opponent}` : sportName(leg.league)}, {startTime(leg.startsAt)}
          </div>
        </div>
        {grade ? (
          <ResultBadge result={grade.result} actual={grade.actual} title={grade.note} className="text-[14px]" />
        ) : started ? (
          <ResultBadge result="open" title={graded.notes[leg.id] ?? "Scored from the box score once the game is over"} className="text-[14px]" />
        ) : ready ? (
          <VerdictChip verdict={together ? "trio" : (judged?.verdict ?? (alt ? "check" : "unsure"))} word={together?.word} />
        ) : null}
        <Button variant="ghost" size="icon" className="-mr-2 -mt-1.5 h-10 w-10 shrink-0" aria-label={`Remove ${leg.player}`} onClick={() => onRemove(leg)}>
          <Trash2 size={16} />
        </Button>
      </div>
      {!started && ready ? (
        <>
          {alt ? null : <ChanceMeter p={counted} need={together ? undefined : need} className="mt-3 max-w-[420px]" />}
          {why ? <p className="mt-2 max-w-[62ch] text-[14px] leading-relaxed text-[var(--fg-muted)]">{why}</p> : null}
        </>
      ) : null}
    </li>
  );
}

/** "Build best N", asked for the way a person would. */
function BuildForMe({ desk, onBuilt }: { desk: SlipDesk; onBuilt: (said: string) => void }) {
  const [n, setN] = useState(3);
  const [league, setLeague] = useState("");
  const sport = useId();
  return (
    <Panel className="px-4 py-4">
      <h2 className="text-[16px] font-semibold text-[var(--fg)]">Build a slip for me</h2>
      <p className="mt-1 text-[14px] leading-relaxed text-[var(--fg-muted)]">
        Takes the likeliest picks the desk can judge. That doesn&apos;t make them good bets, so read the answer at the top before you play.
      </p>
      <div role="group" aria-label="How many picks" className="mt-3 grid grid-cols-5 gap-1.5">
        {[2, 3, 4, 5, 6].map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={n === k}
            aria-label={`${k} picks`}
            onClick={() => setN(k)}
            className={cn(
              "h-10 rounded-lg text-[15px] tabular-nums transition-colors",
              n === k ? "bg-[var(--panel-3)] font-medium text-[var(--fg)] ring-1 ring-inset ring-[var(--fg-dim)]" : "bg-[var(--panel-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]",
            )}
          >
            {k}
          </button>
        ))}
      </div>
      <label htmlFor={sport} className="sr-only">
        Sport
      </label>
      <select
        id={sport}
        value={league}
        onChange={(e) => setLeague(e.target.value)}
        className="mt-2 h-10 w-full rounded-lg bg-[var(--panel-2)] px-3 text-[15px] text-[var(--fg)]"
      >
        <option value="">All sports</option>
        {desk.leagues.map((l) => (
          <option key={l} value={l}>
            {sportName(l)}
          </option>
        ))}
      </select>
      <Button variant="secondary" className="mt-3 h-11 w-full" disabled={!desk.canBuild} onClick={() => onBuilt(buildWords(desk.build(n, league || null)))}>
        <Wand2 size={16} aria-hidden /> Build {n} picks
      </Button>
      {desk.slip.legs.length ? <p className="mt-2 text-[13px] text-[var(--fg-dim)]">Replaces what&apos;s on your slip. You can undo it.</p> : null}
    </Panel>
  );
}
