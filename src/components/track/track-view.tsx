"use client";

import { CheckCircle2, ChevronRight, CircleHelp, XCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CalibrationChart } from "@/components/charts/calibration-chart";
import { RulesCard } from "@/components/track/rules-card";
import { EvidenceCard, Standouts } from "@/components/track/score-card";
import { Button } from "@/components/ui/button";
import { chip } from "@/components/ui/chip";
import { Fold } from "@/components/ui/fold";
import { PageHead } from "@/components/ui/page-head";
import { ResultBadge } from "@/components/ui/result-badge";
import { Select } from "@/components/ui/select";
import { Term } from "@/components/ui/term";
import { pct, stamp, startTime, timeOfDay } from "@/lib/format";
import { PLAIN_NEEDS, type LearnedSummary } from "@/lib/learn";
import { statName } from "@/lib/pricing/move";
import {
  basisOf,
  chanceOf,
  countedOf,
  favouredSide,
  marketShift,
  MOVE_MIN,
  rateOfSums,
  type BooksCheck,
  type CloseRow,
  type Group,
  type HistoryCheck,
  type Rate,
  type TrackLine,
  type TrackPayload,
  type TrackReport,
} from "@/lib/track";
import { cn } from "@/lib/utils";

type Range = "7" | "30" | "all";
const RANGES: [Range, string][] = [
  ["7", "Last 7 days"],
  ["30", "Last 30 days"],
  ["all", "Everything"],
];
/** Below this many graded lines a hit rate says little. */
const MIN_JUDGE = 30;

const points = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}`;
const dayWord = (d: string) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));

/** Whether a hit rate clears a bar, judged by its 95% range: icon and words, never color alone. */
function Verdict({ rate, bar, words, neutral }: { rate: Rate | null; bar: number; words: [string, string]; neutral?: string }) {
  if (!rate || rate.n < MIN_JUDGE) {
    return (
      <span className="inline-flex items-center gap-1 text-[13px] text-[var(--fg-muted)]">
        <CircleHelp size={13} className="shrink-0" style={{ color: "var(--fg-dim)" }} aria-hidden /> Too few lines to judge yet
      </span>
    );
  }
  if (rate.low > bar || rate.high < bar) {
    const above = rate.low > bar;
    const Icon = above ? CheckCircle2 : XCircle;
    return (
      <span className="inline-flex gap-1 text-[13px] text-[var(--fg-muted)]">
        <Icon size={13} className="mt-[3px] shrink-0" style={{ color: above ? "var(--good)" : "var(--critical)" }} aria-hidden /> {above ? words[0] : words[1]}
      </span>
    );
  }
  return (
    <span className="inline-flex gap-1 text-[13px] text-[var(--fg-muted)]">
      <CircleHelp size={13} className="mt-[3px] shrink-0" style={{ color: "var(--fg-dim)" }} aria-hidden />{" "}
      {neutral ?? `Not clear yet: the 95% range spans ${pct(bar)}`}
    </span>
  );
}

function Tile({ title, rate, said, children }: { title: string; rate: Rate | null; said: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-[var(--panel)] px-4 py-3">
      <div className="text-[13px] font-medium text-[var(--fg)]">{title}</div>
      {rate ? (
        <>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="num text-[24px] font-semibold text-[var(--fg)]">{pct(rate.actual)}</span>
            <span className="text-[13px] text-[var(--fg-muted)]">hit</span>
          </div>
          <div className="text-[13px] text-[var(--fg-muted)]">
            {said} <span className="num text-[var(--fg)]">{pct(rate.predicted)}</span> · <span className="num">{rate.n}</span> line{rate.n === 1 ? "" : "s"} ·
            95% range <span className="num">{pct(rate.low, 0)}–{pct(rate.high, 0)}</span>
          </div>
        </>
      ) : (
        <div className="mt-1 text-[14px] text-[var(--fg-muted)]">None graded yet</div>
      )}
      {children ? <div className="mt-1.5">{children}</div> : null}
    </div>
  );
}

function GroupTable({ title, rows }: { title: string; rows: Group[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="overflow-x-auto">
      <table className="desk-table">
        <thead>
          <tr>
            <th>{title}</th>
            <th className="r">Lines</th>
            <th className="r">Desk said</th>
            <th className="r">Hit</th>
            <th className="r max-sm:hidden">Difference</th>
            <th className="r">
              <Term text="Where the true rate probably sits, given how few lines there are. It narrows as more are graded.">95% range</Term>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((g) => (
            <tr key={g.label}>
              <td>{g.label}</td>
              <td className="r num">{g.n}</td>
              <td className="r num">{pct(g.predicted)}</td>
              <td className="r num text-[var(--fg)]">{pct(g.actual)}</td>
              <td className="r num max-sm:hidden">{points(g.actual - g.predicted)}</td>
              <td className="r num whitespace-nowrap text-[var(--fg-muted)]">
                {pct(g.low, 0)}–{pct(g.high, 0)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The graded lines sliced one way at a time. */
function GroupsCard({ r }: { r: TrackReport }) {
  const slices = (
    [
      ["League", r.byLeague],
      ["Priced by", r.bySource],
      ["More or Less", r.bySide],
      ["Books", r.byBooks],
      ["Payout", r.byPayout],
      ["Stat", r.byStat],
    ] as [string, Group[]][]
  ).filter(([, rows]) => rows.length > 0);
  const [at, setAt] = useState("League");
  const [label, rows] = slices.find(([l]) => l === at) ?? slices[0] ?? [at, []];
  if (rows.length === 0) return null;
  return (
    <div className="rounded-xl bg-[var(--panel)]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--grid)] px-4 py-3">
        <h2 className="card-title">Where the desk is right, and where it isn&apos;t</h2>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Split the graded lines by">
          {slices.map(([l]) => (
            <button key={l} onClick={() => setAt(l)} aria-pressed={l === label} className={chip(l === label, "panel")}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <GroupTable title={label} rows={rows} />
      <Standouts r={r} />
    </div>
  );
}

/** A check that runs in the background: its question and what it says so far, with the numbers inside. */
function Check({ title, says, children }: { title: string; says: string; children: React.ReactNode }) {
  return (
    <details className="group/check border-t border-[var(--grid)] first-of-type:border-t-0">
      <summary className="flex cursor-pointer list-none gap-2 px-4 py-3 hover:bg-[var(--panel-2)] [&::-webkit-details-marker]:hidden">
        <ChevronRight size={16} className="mt-0.5 shrink-0 text-[var(--fg-dim)] transition-transform group-open/check:rotate-90" aria-hidden />
        <span className="min-w-0">
          <span className="block text-[14px] font-medium">{title}</span>
          <span className="block text-[13px] text-[var(--fg-muted)]">{says}</span>
        </span>
      </summary>
      <div className="pb-2 md:pl-6">{children}</div>
    </details>
  );
}

/** Lines needed before the log-loss comparison says which is better. */
const MIN_LOSS_JUDGE = 300;

function HistoryCard({ h }: { h: HistoryCheck }) {
  const rows: [string, number][] = [
    ["The desk's price alone", h.market],
    ["With history mixed in (price counted twice)", h.blend],
    ["Player history alone", h.history],
  ];
  const gain = (h.market - h.blend) / h.market;
  const says =
    h.n < MIN_LOSS_JUDGE
      ? `Too few lines to say yet: ${h.n} of about ${MIN_LOSS_JUDGE}`
      : gain > 0.001
        ? "So far it helps a little, which earlier tests didn't find"
        : gain < -0.001
          ? "So far it makes the price worse, so the desk leaves it out"
          : "So far it neither helps nor hurts";
  return (
    <Check title="Does the player's own history add anything?" says={says}>
      <p className="max-w-[80ch] px-4 text-[13px] leading-relaxed text-[var(--fg-muted)]">
        The desk leaves history out of its prices: on 78 finished NBA games, mixing it in made the books&apos; price no more accurate. This keeps checking.
        If history did help, lines where it agreed with the price would hit more often than lines where it didn&apos;t, and the mix would score better than
        the price alone.
      </p>
      <div className="grid gap-2 p-3 md:grid-cols-2">
        <Tile title="History agreed with the price" rate={h.agree} said="Desk said" />
        <Tile title="History leaned the other way" rate={h.disagree} said="Desk said" />
      </div>
      <div className="overflow-x-auto">
        <table className="desk-table">
          <thead>
            <tr>
              <th>Prediction error ({h.n} lines)</th>
              <th className="r">Log loss</th>
              <th className="r">vs the price alone</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, v], i) => (
              <tr key={label}>
                <td>{label}</td>
                <td className="r num">{v.toFixed(4)}</td>
                <td className="r text-[var(--fg-muted)]">
                  {i === 0 ? (
                    "—"
                  ) : (
                    <>
                      <span className="num">{((Math.abs(v - h.market) / h.market) * 100).toFixed(1)}%</span> {v <= h.market ? "better" : "worse"}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-4 py-2.5 text-[13px] text-[var(--fg-muted)]">
        Lower is better.{h.n < MIN_LOSS_JUDGE ? ` Differences this small need about ${MIN_LOSS_JUDGE} lines before they mean anything.` : ""}
      </p>
    </Check>
  );
}

function BooksCard({ b }: { b: BooksCheck }) {
  const rows: [string, number][] = [
    ["Cheat sheet alone", b.sheet],
    ["Sportsbooks alone (the desk's price)", b.extra],
    ["The two averaged", b.blend],
  ];
  const best = rows.reduce((m, r) => (r[1] < m[1] ? r : m));
  const says =
    b.n < MIN_LOSS_JUDGE
      ? `Too few lines to say yet: ${b.n} of about ${MIN_LOSS_JUDGE}`
      : best[0] === rows[1]![0]
        ? "So far the sportsbooks do, so the desk uses only them"
        : `So far "${best[0].toLowerCase()}" scores best, which earlier tests didn't find`;
  return (
    <Check title="Sportsbooks or the cheat sheet: whose chances come true?" says={says}>
      <p className="max-w-[80ch] px-4 text-[13px] leading-relaxed text-[var(--fg-muted)]">
        On lines both priced, the desk uses the sportsbooks (from the extra books&apos; keys) and ignores the sheet&apos;s chance: on finished games the
        sheet added nothing to theirs. This keeps checking that.
      </p>
      <div className="grid gap-2 p-3 md:grid-cols-2">
        <Tile title="Both favoured the same side" rate={b.agree} said="Desk said" />
        <Tile title="They favoured different sides" rate={b.disagree} said="Desk said" />
      </div>
      <div className="overflow-x-auto">
        <table className="desk-table">
          <thead>
            <tr>
              <th>Prediction error ({b.n} lines)</th>
              <th className="r">Log loss</th>
              <th className="r">vs sheet alone</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, v], i) => (
              <tr key={label}>
                <td>{label}</td>
                <td className="r num">{v.toFixed(4)}</td>
                <td className="r text-[var(--fg-muted)]">
                  {i === 0 ? (
                    "—"
                  ) : (
                    <>
                      <span className="num">{((Math.abs(v - b.sheet) / b.sheet) * 100).toFixed(1)}%</span> {v <= b.sheet ? "better" : "worse"}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-4 py-2.5 text-[13px] text-[var(--fg-muted)]">
        Lower is better.{b.n < MIN_LOSS_JUDGE ? ` Differences this small need about ${MIN_LOSS_JUDGE} lines before they mean anything.` : ""}
      </p>
    </Check>
  );
}

/** The desk's prices next to where the books closed: a verdict on the price that doesn't wait for hundreds of results. */
function CloseCard({ rows }: { rows: CloseRow[] }) {
  return (
    <div className="rounded-xl bg-[var(--panel)]">
      <div className="border-b border-[var(--grid)] px-4 py-3">
        <h2 className="card-title">Did the books end up agreeing?</h2>
        <p className="mt-0.5 max-w-[80ch] text-[13px] leading-relaxed text-[var(--fg-muted)]">
          The books&apos; last price before a game is the best estimate there is, so it judges the desk long before there are enough results. Closing
          near the desk&apos;s chance means the price was right. Closing well below it means the edge was never there, or was gone by game time.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="desk-table">
          <thead>
            <tr>
              <th>Standard lines</th>
              <th className="r">Lines</th>
              <th className="r max-sm:hidden">Price said</th>
              <th className="r">
                <Term id="counted">Counted</Term>
              </th>
              <th className="r">Books closed at</th>
              <th className="r max-sm:hidden">Hit</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <td>{r.label}</td>
                <td className="r num">{r.n}</td>
                <td className="r num max-sm:hidden">{pct(r.said)}</td>
                <td className="r num">{pct(r.counted)}</td>
                <td className="r num text-[var(--fg)]">{pct(r.close)}</td>
                <td className="r num whitespace-nowrap max-sm:hidden">
                  {r.hit ? (
                    <>
                      {pct(r.hit.actual)} <span className="text-[var(--fg-dim)]">of {r.hit.n}</span>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Spreads worth naming: the ones results have moved at least this much. */
const SHIFT_MIN = 0.005;

/** What finished games have changed in how the desk prices, and its two running checks. */
function LearnedCard({ l }: { l: LearnedSummary }) {
  const shifted = l.spreads.filter((s) => Math.abs(s.change) >= SHIFT_MIN);
  const checks: Group[] = (
    [
      [`If PrizePicks had kept the books' opening number: sides worth ${pct(1 / Math.sqrt(3))} or more by the close`, l.kept],
      ["More on lines where the books take 10% or more (0.5 threes and the like)", l.lopsided],
    ] as const
  ).flatMap(([label, c]) => {
    const r = rateOfSums(c);
    return r ? [{ label, ...r }] : [];
  });
  return (
    <Check
      title="What have finished games taught the desk?"
      says={l.days > 0 ? `${l.games} games read since December's tests` : "No new lessons yet: it still uses December's tests"}
    >
      <p className="max-w-[80ch] px-4 text-[13px] leading-relaxed text-[var(--fg-muted)]">
        From 5 AM Eastern, by itself, it reads the closing prices and final stats of the last game day (one of SportsGameOdds&apos; 2,500 free monthly reads per
        game) and adjusts how it prices. It starts from 182 games tested in December 2026, and 303 more for early prices, so one odd night moves little. A night
        it misses is read later, up to a week back.
      </p>
      <ul className="space-y-1.5 px-4 py-3 text-[13px] leading-relaxed text-[var(--fg-muted)]">
        <li>
          <span className="text-[var(--fg)]">Read so far:</span>{" "}
          {l.lastDay == null ? (
            "nothing yet."
          ) : l.days > 0 ? (
            <>
              <span className="num">{l.games}</span> games and <span className="num">{l.props.toLocaleString()}</span> props from{" "}
              <span className="num">{l.days}</span> game day{l.days === 1 ? "" : "s"} since those tests. Newest: {dayWord(l.lastDay)}, read {stamp(l.readAt)}.
            </>
          ) : (
            <>
              {dayWord(l.lastDay)} (read {stamp(l.readAt)}), for its closing prices. Those games are already part of the starting values, so the first
              lesson comes from the next game day.
            </>
          )}
        </li>
        <li>
          <span className="text-[var(--fg)]">Moving a price to another number:</span>{" "}
          {shifted.length ? (
            <>
              players have landed{" "}
              {shifted.slice(0, 3).map((s, i) => (
                <span key={`${s.league}|${s.stat}`}>
                  {i > 0 ? ", " : ""}
                  <span className="num text-[var(--fg)]">{pct(Math.abs(s.change))}</span> {s.change > 0 ? "further from" : "closer to"} their average in {s.league}{" "}
                  {statName(s.stat)} ({s.props.toLocaleString()} props)
                </span>
              ))}
              {shifted.length > 3 ? <>, with smaller changes in {shifted.length - 3} more stats</> : null}. Goblins, demons and lines the books hang at
              another number use this.
            </>
          ) : (
            "still at the starting values."
          )}
        </li>
        <li>
          <span className="text-[var(--fg)]">Four or more sportsbooks:</span> the desk counts a little less than they say, to be careful. Over{" "}
          <span className="num">{l.plain.games.toLocaleString()}</span> games their own chance has {l.plain.ahead >= 0 ? "been nearer" : "not been nearer"} what happened, by{" "}
          <span className="num text-[var(--fg)]">{Math.abs(l.plain.ahead).toFixed(1)}</span> standard errors. {l.plain.ahead >= PLAIN_NEEDS ? "That's past the" : "At"}{" "}
          <span className="num">{PLAIN_NEEDS}</span> {l.plain.ahead >= PLAIN_NEEDS ? "asked for, so it's time to stop taking that off." : "it's time to stop taking that off."}
        </li>
        <li>
          <span className="text-[var(--fg)]">Lines only the cheat sheet prices:</span> the desk counts{" "}
          <span className="num text-[var(--fg)]">{pct(l.sheetLean, 0)}</span> of how far the sheet leans from 50%
          {l.sheetLines > 0 ? (
            <>
              , after <span className="num">{l.sheetLines}</span> more line{l.sheetLines === 1 ? "" : "s"} checked against the books&apos; close
            </>
          ) : null}
          .
        </li>
        <li>
          <span className="text-[var(--fg)]">Prices read early in the day:</span>{" "}
          {l.early.length ? (
            <>
              what several books lean to six hours before a game loses{" "}
              {l.early.map((e, i) => (
                <span key={e.league}>
                  {i > 0 ? ", " : ""}
                  <span className="num text-[var(--fg)]">{pct(e.lost, 0)}</span> by the start in the {e.league}
                </span>
              ))}
              , after <span className="num">{l.early.reduce((n, e) => n + e.lines, 0).toLocaleString()}</span> more prices checked against the close. The desk takes that
              off beforehand.
            </>
          ) : (
            "still at the starting values: 7% of what several books lean to is gone between six hours ahead and the start, and a third of what one book does."
          )}
        </li>
      </ul>
      <GroupTable title="Checks on those games" rows={checks} />
    </Check>
  );
}

/** Graded lines shown before the rest are asked for. */
const RECENT_SHORT = 10;

function RecentTable({ lines: all }: { lines: TrackLine[] }) {
  const [open, setOpen] = useState(false);
  const lines = open ? all : all.slice(0, RECENT_SHORT);
  const closes = all.some((l) => l.close);
  return (
    <>
      <div className="overflow-x-auto">
        <table className="desk-table">
          <thead>
            <tr>
              <th>Pick the desk favoured</th>
              <th className="max-md:hidden">Game</th>
              <th className="r">Price said</th>
              {closes ? (
                <th className="r max-md:hidden">
                  <Term text="The books' last chance for the same pick before the game started.">Close</Term>
                </th>
              ) : null}
              <th className="r max-md:hidden">Priced by</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const side = favouredSide(l);
              const now = chanceOf(l.last, side);
              // Like against like, so books joining or dropping out never reads as a move.
              const shift = marketShift(l);
              const moved = shift != null && Math.abs(shift) >= MOVE_MIN ? (side === "over" ? shift : -shift) : null;
              const sheetOnly = basisOf(l.last) === "sheet";
              const result = l.result === "push" ? "push" : l.result === side ? "hit" : "miss";
              return (
                <tr key={l.key}>
                  <td className="md:min-w-[220px]">
                    <span className="text-[var(--fg)]">{l.player}</span> {side === "over" ? "More" : "Less"} <span className="num">{l.line}</span> {l.stat}
                    {l.tier !== "standard" ? <span className="text-[var(--fg-dim)]"> ({l.tier})</span> : null}
                    <div className="text-[12px] text-[var(--fg-dim)] md:hidden">
                      {l.league} · {l.team ?? "?"} vs {l.opponent ?? "?"}
                    </div>
                  </td>
                  <td className="whitespace-nowrap text-[13px] text-[var(--fg-muted)] max-md:hidden">
                    {l.league} · {l.team ?? "?"} vs {l.opponent ?? "?"} · {startTime(l.startsAt)}
                  </td>
                  <td className="r num whitespace-nowrap">
                    {pct(now)}
                    {sheetOnly && l.tier === "standard" ? (
                      <div className="text-[12px] text-[var(--fg-dim)]" title="Only the cheat sheet prices it, so about a quarter of its lean counts">
                        counted {pct(countedOf(l, side))}
                      </div>
                    ) : null}
                    {moved != null ? (
                      <div className="text-[12px] text-[var(--fg-dim)]" title={`Points this side moved between the first and last saved price, ${timeOfDay(l.first.at)} to ${timeOfDay(l.last.at)}`}>
                        {points(moved)} since {timeOfDay(l.first.at)}
                      </div>
                    ) : null}
                  </td>
                  {closes ? <td className="r num max-md:hidden">{l.close ? pct(side === "over" ? l.close.over : 1 - l.close.over) : "—"}</td> : null}
                  <td className="r whitespace-nowrap text-[13px] text-[var(--fg-muted)] max-md:hidden">
                    {sheetOnly ? (
                      "Sheet only"
                    ) : (
                      <>
                        <span className="num">{l.last.extraBooks ?? l.last.books}</span> book{(l.last.extraBooks ?? l.last.books) === 1 ? "" : "s"}
                      </>
                    )}
                  </td>
                  <td>
                    <ResultBadge result={result} actual={l.actual} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {all.length > RECENT_SHORT ? (
        <div className="px-3 py-2">
          <Button size="sm" variant="ghost" onClick={() => setOpen((v) => !v)}>
            {open ? "Show fewer" : `Show all ${all.length}`}
          </Button>
        </div>
      ) : null}
    </>
  );
}

export function TrackView() {
  const [range, setRange] = useState<Range>("30");
  const [league, setLeague] = useState("all");
  const [minBooks, setMinBooks] = useState(1);
  const [stdOnly, setStdOnly] = useState(false);
  const [data, setData] = useState<TrackPayload | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [gradedNow, setGradedNow] = useState(0);
  const [gradeState, setGradeState] = useState<"idle" | "done" | "failed">("idle");

  const query = new URLSearchParams({ range, league, books: String(minBooks), std: stdOnly ? "1" : "0" }).toString();

  useEffect(() => {
    let live = true;
    fetch(`/api/track?${query}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<TrackPayload>) : Promise.reject(new Error(String(r.status)))))
      .then((d) => {
        if (!live) return;
        setData(d);
        setLoadedKey(query);
        setError(null);
      })
      .catch(() => live && setError("Couldn't load the track record. Is the desk's server running?"));
    return () => {
      live = false;
    };
  }, [query, tick]);

  // Grades finished games once per visit, a batch at a time, then reloads the numbers.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const started = useRef(false);
  useEffect(() => {
    if (!data || data.pending === 0 || started.current) return;
    started.current = true;
    void (async () => {
      let total = 0;
      try {
        for (let i = 0; i < 40; i++) {
          const res = await fetch("/api/track", { method: "POST" });
          if (!res.ok) throw new Error(String(res.status));
          const j = (await res.json()) as { graded: number; left: number };
          total += j.graded;
          if (mounted.current) setGradedNow(total);
          if (j.left === 0) break;
        }
        if (mounted.current) {
          setGradeState("done");
          setTick((t) => t + 1);
        }
      } catch {
        if (mounted.current) setGradeState("failed");
      }
    })();
  }, [data]);

  const grading = data != null && data.pending > 0 && gradeState === "idle";
  const r = data?.report ?? null;
  const refreshing = loadedKey !== query;
  // Neither waits for graded lines, so they show from the first night on.
  const close = r && r.close.length > 0 ? <CloseCard rows={r.close} /> : null;
  const checks =
    data?.learned || r?.books || r?.history ? (
      <div className="overflow-hidden rounded-xl bg-[var(--panel)]">
        <h2 className="border-b border-[var(--grid)] px-4 py-3 card-title">Checks the desk runs on itself</h2>
        {data?.learned ? <LearnedCard l={data.learned} /> : null}
        {r?.books ? <BooksCard b={r.books} /> : null}
        {r?.history ? <HistoryCard h={r.history} /> : null}
      </div>
    ) : null;

  return (
    <div className="space-y-4">
      <PageHead title="Track record">
        Do the desk&apos;s chances come true? Every priced line on the free cheat sheet is saved, then scored by itself the next morning, page open or not:
        what the player did, and where the sportsbooks closed (NBA, NFL and NHL).
      </PageHead>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Range">
          {RANGES.map(([v, label]) => (
            <button
              key={v}
              onClick={() => setRange(v)}
              aria-pressed={range === v}
              className={chip(range === v)}
            >
              {label}
            </button>
          ))}
        </div>
        <Select value={league} onChange={(e) => setLeague(e.target.value)} className="h-9 w-auto md:h-8 text-[13px]" aria-label="League">
          <option value="all">All leagues</option>
          {(data?.leagues ?? []).map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </Select>
        <Select value={String(minBooks)} onChange={(e) => setMinBooks(Number(e.target.value))} className="h-9 w-auto md:h-8 text-[13px]" aria-label="Books">
          <option value="1">Any number of books</option>
          <option value="2">2 or more books</option>
          <option value="4">4 or more books (what picks need)</option>
        </Select>
        <label className="flex items-center gap-1.5 text-[var(--fg-muted)]" title="Leave out lines PrizePicks marks odds-adjusted">
          <input type="checkbox" checked={stdOnly} onChange={(e) => setStdOnly(e.target.checked)} />
          Standard payout only
        </label>
      </div>

      {error ? (
        <p role="alert" className="text-[14px] text-[var(--neg)]">
          {error}
        </p>
      ) : null}

      {data && r ? (
        <div className={cn("space-y-4 transition-opacity", refreshing && "opacity-60")}>
          <p role="status" className="text-[13px] text-[var(--fg-muted)]">
            {data.firstDay ? (
              <>
                Saving since <span className="text-[var(--fg)]">{dayWord(data.firstDay)}</span>: <span className="num">{r.saved}</span> line
                {r.saved === 1 ? "" : "s"} in this view, <span className="num">{r.graded}</span> graded
                {r.pushes ? <>, {r.pushes} pushed</> : null}
                {r.voids ? <>, {r.voids} void (didn&apos;t play)</> : null}
                {r.waiting ? <>, {r.waiting} waiting for their games</> : null}
                {r.skipped ? <>, {r.skipped} ESPN can&apos;t grade</> : null}.
              </>
            ) : (
              "Nothing saved yet."
            )}{" "}
            {grading ? `Grading finished games from ESPN box scores… ${gradedNow} so far.` : null}
            {gradeState === "failed" ? "Grading stopped (ESPN didn't answer); it will try again next visit." : null}
          </p>

          {r.graded === 0 ? (
            <>
              <div className="rounded-xl bg-[var(--panel)] px-4 py-4 text-[14px] leading-relaxed text-[var(--fg-muted)]">
                {data.firstDay
                  ? "No results yet. Lines are graded the morning after their games, so the first results show up then."
                  : "The desk saves the cheat sheet's prices each time it reads them (every 10 minutes while a page is open or games are close), so this fills itself in. Open the Board to start."}
              </div>
              <EvidenceCard report={null} />
              <RulesCard />
              {close}
              {checks}
            </>
          ) : (
            <>
              <EvidenceCard report={r} />
              <RulesCard />
              <div className="grid gap-3 md:grid-cols-3">
                <Tile title="The side the desk favoured" rate={r.overall} said="Desk said">
                  <Verdict
                    rate={r.overall}
                    bar={r.overall?.predicted ?? 0.5}
                    words={["Hits more often than the desk said", "Hits less often than the desk said"]}
                    neutral="In line with the desk's chances (inside the 95% range)"
                  />
                </Tile>
                <Tile title={`Worth playing: ${pct(r.threshold)} or better`} rate={r.playable} said="Desk said">
                  <Verdict rate={r.playable} bar={r.threshold} words={["Beating the 2-pick break-even", "Below the 2-pick break-even"]} />
                </Tile>
                <Tile title={`Lines the market moved on (${Math.round(MOVE_MIN * 100)}+ points)`} rate={r.moved} said="For the side it moved to, the desk said">
                  <span className="text-[13px] text-[var(--fg-dim)]">If these hit more than the desk said, late moves keep going.</span>
                </Tile>
              </div>

              <div className="rounded-xl bg-[var(--panel)]">
                <div className="border-b border-[var(--grid)] px-4 py-3">
                  <h2 className="card-title">Said against what happened</h2>
                  <p className="mt-0.5 max-w-[90ch] text-[13px] leading-relaxed text-[var(--fg-muted)]">
                    Each dot is a band of lines by the counted chance of the side the desk favoured. On the diagonal, they hit as often as it said; above
                    the break-even line, often enough to profit at the standard 2-pick payout. Bars show the 95% range: with few lines they&apos;re wide.
                  </p>
                </div>
                <div className="px-2 pt-3">
                  <CalibrationChart buckets={r.calibration} threshold={r.threshold} />
                </div>
                <Fold label="The same as a table" className="px-4 pb-2">
                  <div className="-mx-4">
                    <GroupTable
                      title="Counted"
                      rows={r.calibration.map((b) => ({ ...b, label: `${pct(b.lo, 1)}–${b.hi >= 1 ? "100%" : pct(b.hi, 1)}` }))}
                    />
                  </div>
                </Fold>
              </div>

              {close}
              <GroupsCard r={r} />
              {checks}

              <div className="rounded-xl bg-[var(--panel)]">
                <h2 className="border-b border-[var(--grid)] px-4 py-3 card-title">Latest graded lines</h2>
                <RecentTable lines={data.recent} />
              </div>
            </>
          )}

          <p className="max-w-[80ch] text-[13px] leading-relaxed text-[var(--fg-dim)]">
            Lines are scored on the counted chance, the number Pick of the Day and Best entry judge by: the sportsbooks&apos; price less its noise, or
            about a quarter of the lean when only the cheat sheet prices a line. When PrizePicks moves a number during the day, only the last one
            counts. Results come from the finished games the desk reads each morning, or from ESPN box scores.
            A hit rate needs a few hundred lines before it means much; the 95% range says how sure it is. See also the{" "}
            <Link className="link" href="/ledger">
              Ledger
            </Link>{" "}
            for your own bets.
          </p>
        </div>
      ) : !error ? (
        <p className="text-[14px] text-[var(--fg-muted)]">Loading…</p>
      ) : null}
    </div>
  );
}
