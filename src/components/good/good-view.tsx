"use client";

import { Check, ChevronDown, Plus } from "lucide-react";
import { useCallback, useState } from "react";
import { OtherAppsNote } from "@/components/apps/apps-view";
import { BehindBadge } from "@/components/board/behind-badge";
import { PastBadge, TopMark } from "@/components/good/marks";
import { Discounts } from "@/components/research/discounts";
import { PricesAsOf } from "@/components/simple/parts";
import { Standing } from "@/components/simple/pick-row";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Fold } from "@/components/ui/fold";
import { PageHead } from "@/components/ui/page-head";
import { Term } from "@/components/ui/term";
import { UndoBar, type Undoable } from "@/components/ui/undo-bar";
import { behindOf } from "@/lib/behind";
import { candidateSlipLeg } from "@/lib/client/candidates";
import { MAX_LEGS, useSlip } from "@/lib/client/desk";
import { useGoodPicks } from "@/lib/client/good-picks";
import { pct, pts, startTime, timeOfDay, unbroken } from "@/lib/format";
import { ALSO_WORDS, alsoTitle, pastScore, waitingWords, type GoodPick, type PastPick } from "@/lib/good-picks";
import { BOOKS_NEEDED, countedOf, matchup, type PickCandidate } from "@/lib/pick";
import { pressWord, type Bars } from "@/lib/plain";
import { bookLabel, type PayoutEntry } from "@/lib/types";
import { cn } from "@/lib/utils";

/** The day's good picks with their numbers: what each counts, against what it needs, and how the earlier ones did. */
export function GoodView() {
  const { desk, call, inEntry, list, words, next, closest, record } = useGoodPicks();
  const { bars, now, ready } = desk;
  const slip = useSlip();
  const [change, setChange] = useState<Undoable | null>(null);
  const forget = useCallback(() => setChange(null), []);

  const picks = call.entry?.legs.map((l) => candidateSlipLeg(l.c)) ?? [];
  const onSlip = picks.length > 0 && slip.legs.length === picks.length && picks.every((l) => slip.has(l.id));
  const fill = () => {
    const before = slip.legs;
    slip.fill(picks);
    setChange({ text: `Put ${picks.length} picks on your slip.`, undo: () => slip.fill(before) });
  };
  const table = (rows: GoodPick[]) => <GoodTable rows={rows} bars={bars} now={now} slip={slip} inEntry={inEntry} />;
  const waiting = waitingWords(list.waiting);

  return (
    <div className="space-y-5">
      <PageHead title={ready ? words.title : "Checking today's picks…"}>
        Every line in every sport that counts {pct(bars.trio)} or more, which is what each pick of a 3-pick Power needs at the standard payout. Each has{" "}
        {BOOKS_NEEDED} or more books behind it (2 in tennis), and PrizePicks&apos; number is still up as far as the desk can tell.
      </PageHead>

      {ready ? (
        <>
          <div className="space-y-2 text-[14px] leading-relaxed text-[var(--fg-muted)]">
            {words.then ? (
              <p className="max-w-[80ch]">{words.then}</p>
            ) : list.now.length === 0 ? (
              <p className="max-w-[80ch]">{words.why}</p>
            ) : null}
            {waiting ? <p className="max-w-[80ch]">{waiting}</p> : null}
            {next ? <p className="max-w-[80ch]">{next}</p> : null}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              {picks.length ? (
                <Button size="sm" variant={onSlip ? "secondary" : "default"} disabled={onSlip} onClick={fill}>
                  {onSlip ? <Check size={13} aria-hidden /> : null}
                  {onSlip ? "That entry is in your slip" : `Put that ${picks.length}-pick in my slip`}
                </Button>
              ) : null}
              <PricesAsOf desk={desk} />
            </div>
          </div>

          <OtherAppsNote desk={desk} />
          {list.now.map((d) => (
            <Section key={d.day} title={list.now.length > 1 || d.label !== "Today" ? d.label : "Good right now"}>
              {table(d.picks)}
            </Section>
          ))}
          {list.carried.length ? (
            <Section title="Only good in the entry" note={`Each counts under ${pct(bars.trio)}, so ${list.carried.length === 1 ? "it's" : "they're"} worth playing only with the entry's other picks.`}>
              {table(list.carried)}
            </Section>
          ) : null}
          {list.look.length ? (
            <Section title="Check the number first" note="The books' prices moved after the desk last saw PrizePicks' number, so it has probably changed. Good only if the app still shows this one.">
              {table(list.look)}
            </Section>
          ) : null}
          {closest ? <p className="max-w-[80ch] text-[14px] leading-relaxed text-[var(--fg-muted)]">{closest}</p> : null}
          <Discounts seen={desk.cheat.data?.discounts} candidates={desk.candidates} payouts={desk.payouts} settings={desk.settings} now={now} ready={ready} record={desk.cheat.data?.pregame?.discounts} className="max-w-[80ch]" />

          {list.past.map(({ day, label, picks: gone }, i) => (
            <Card key={day} className="px-4 py-3">
              <Fold label={label === "Today" ? "Good earlier today" : `Good picks, ${label === "Yesterday" ? "yesterday" : label}`} aside={pastScore(gone) ?? `${gone.length}`} open={i === 0}>
                <PastTable picks={gone} />
              </Fold>
            </Card>
          ))}
          {record ? <p className="max-w-[80ch] text-[13px] text-[var(--fg-dim)]">{record}</p> : null}
        </>
      ) : (
        <div className="h-2.5 w-full max-w-[640px] animate-pulse rounded-full bg-[var(--panel-3)]" role="status" aria-label="Loading" />
      )}
      {change ? <UndoBar change={change} onClose={forget} /> : null}
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <Card>
      <div className="border-b border-[var(--grid)] px-4 py-3">
        <h2 className="text-[16px] font-semibold text-[var(--fg)]">{title}</h2>
        {note ? <p className="mt-0.5 max-w-[80ch] text-[13px] leading-relaxed text-[var(--fg-muted)]">{note}</p> : null}
      </div>
      <div className="overflow-x-auto">{children}</div>
    </Card>
  );
}

/** A pick and its badges, which drop to the next line together where there's no room. */
function Pick({ p, children }: { p: Pick<PickCandidate, "player" | "side" | "line" | "stat">; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
      <span>
        <span className="font-medium text-[var(--fg)]">{p.player}</span>{" "}
        <span className="num text-[var(--fg-muted)]">
          {pressWord(p.side)} {p.line} {p.stat}
        </span>
      </span>
      {children}
    </div>
  );
}

const where = (p: Pick<PickCandidate, "league" | "team" | "opponent" | "game" | "startsAt">) => `${p.league} · ${matchup(p)} · ${unbroken(startTime(p.startsAt))}`;

/** How far a chance is from what it needs, with a tick when it gets there. */
function Over({ by }: { by: number }) {
  return (
    <span className="num inline-flex items-center gap-1 text-[var(--fg)]">
      {by >= 0 ? <Check size={12} className="text-[var(--good-text)]" aria-label="clears it" /> : null}
      {pts(by)}
    </span>
  );
}

function GoodTable({ rows, bars, now, slip, inEntry }: { rows: GoodPick[]; bars: Bars; now: number; slip: ReturnType<typeof useSlip>; inEntry: ReadonlyMap<string, PayoutEntry> }) {
  /** Players whose other picks are open. */
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string) => setOpen((had) => new Set(had.has(key) ? [...had].filter((k) => k !== key) : [...had, key]));
  const listed = rows.flatMap((g) => [{ g, under: false }, ...(open.has(g.c.key) ? g.also.map((a) => ({ g: a, under: true })) : [])]);
  return (
    <table className="desk-table">
      <thead>
        <tr>
          <th>Pick</th>
          <th className="r max-lg:hidden">
            <Term id="fair">Market chance</Term>
          </th>
          <th className="r">
            <Term id="counted">Counted</Term>
          </th>
          <th className="r">
            <Term title="Against a 3-pick" text="Points over what each pick of a 3-pick Power needs at the standard 6×, with the return you set in Settings on top.">
              vs {pct(bars.trio)}
            </Term>
          </th>
          <th className="r max-lg:hidden">
            <Term id="breakEven">2-pick, vs {pct(bars.need)}</Term>
          </th>
          <th className="max-xl:hidden">Books</th>
          <th className="max-md:hidden">
            <Term title="Number seen" text="When PrizePicks was last seen with this number. Check it in the app: if it's another one, the pick is off.">
              Number seen
            </Term>
          </th>
          <th>
            <span className="sr-only">Slip</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {listed.map(({ g, under }) => {
          const { c, top } = g;
          const behind = behindOf({ side: c.side, chance: c.fair, line: c.line, number: c.number, opened: c.opened });
          const leg = candidateSlipLeg(c);
          const on = slip.has(leg.id);
          return (
            <tr key={c.key}>
              <td className={cn("sm:min-w-[260px]", under && "pl-8!")}>
                {top ? <TopMark className="mb-0.5 text-[12px]" /> : null}
                <Pick p={c}>
                  {inEntry.has(c.key) ? (
                    <Badge tone="accent" title="One of the picks the desk would play together right now">
                      In the entry
                    </Badge>
                  ) : null}
                  {c.adjusted ? (
                    <Badge tone="muted" title="PrizePicks marks this line odds-adjusted: it may pay less than the standard table">
                      adj.
                    </Badge>
                  ) : null}
                  {behind ? <BehindBadge b={behind} line={c.line} lineAsOf={c.lineAsOf} pricesAsOf={c.pricesAsOf} now={now} className="max-sm:whitespace-normal" /> : null}
                </Pick>
                <Standing pick={c} className="text-[12px]" />
                <div className="text-[12px] text-[var(--fg-dim)]">
                  {where(c)}
                  {c.lineAsOf ? <span className="md:hidden"> · number seen {unbroken(timeOfDay(c.lineAsOf))}</span> : null}
                </div>
                {g.also.length ? (
                  <button
                    type="button"
                    aria-expanded={open.has(c.key)}
                    onClick={() => toggle(c.key)}
                    className="mt-1 inline-flex items-center gap-1 text-left text-[13px] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                  >
                    {alsoTitle(g)}
                    <ChevronDown size={14} className={cn("shrink-0 transition-transform", open.has(c.key) && "rotate-180")} aria-hidden />
                  </button>
                ) : null}
                {open.has(c.key) ? <div className="mt-0.5 max-w-[60ch] text-[13px] text-[var(--fg-muted)]">{ALSO_WORDS}</div> : null}
              </td>
              <td className="r num max-lg:hidden">{pct(c.fair)}</td>
              <td className="r num text-[var(--fg)]">{pct(countedOf(c))}</td>
              <td className="r">
                <Over by={countedOf(c) - bars.trio} />
              </td>
              <td className="r max-lg:hidden">
                <Over by={countedOf(c) - bars.need} />
              </td>
              <td className="text-[13px] text-[var(--fg-dim)] max-xl:hidden">{c.books.map(bookLabel).join(", ")}</td>
              <td className="num whitespace-nowrap text-[13px] text-[var(--fg-muted)] max-md:hidden">{c.lineAsOf ? timeOfDay(c.lineAsOf) : "Unknown"}</td>
              <td className="r">
                <Button
                  size="sm"
                  variant={on ? "ghost" : "secondary"}
                  disabled={on || (slip.legs.length >= MAX_LEGS && !slip.legs.some((l) => l.rowId === leg.rowId))}
                  onClick={() => slip.add(leg)}
                  aria-label={on ? `${c.player} is in your slip` : `Add ${c.player} to your slip`}
                >
                  {on ? <Check size={13} aria-hidden /> : <Plus size={13} aria-hidden />}
                  <span className="max-sm:hidden">{on ? "In slip" : "Slip"}</span>
                </Button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function PastTable({ picks }: { picks: PastPick[] }) {
  return (
    <div className="-mx-4 overflow-x-auto">
      <table className="desk-table">
        <thead>
          <tr>
            <th>Pick</th>
            <th className="max-sm:hidden">Found</th>
            <th className="r">
              <Term id="counted">Counted</Term>
            </th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {picks.map((p) => (
            <tr key={`${p.key}|${p.startsAt}`}>
              <td className="sm:min-w-[260px]">
                {p.top ? <TopMark className="mb-0.5 text-[12px]" /> : null}
                <Pick p={p}>
                  {p.carried ? (
                    <Badge tone="muted" title="A little short by itself: it was good as part of that day's entry">
                      entry only
                    </Badge>
                  ) : null}
                </Pick>
                <div className="text-[12px] text-[var(--fg-dim)]">{where(p)}</div>
                {p.why ? <div className="max-w-[60ch] text-[13px] text-[var(--fg-muted)]">{p.why}</div> : null}
              </td>
              <td className="num whitespace-nowrap text-[13px] text-[var(--fg-muted)] max-sm:hidden">{timeOfDay(p.at)}</td>
              <td className="r num">{pct(p.chance)}</td>
              <td>
                <PastBadge pick={p} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
