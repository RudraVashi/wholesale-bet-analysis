"use client";

import { CheckCircle2, CircleHelp, Target, XCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CalibrationChart } from "@/components/charts/calibration-chart";
import { Select } from "@/components/ui/select";
import { ResultBadge } from "@/components/ui/result-badge";
import { pct, startTime, timeOfDay } from "@/lib/format";
import {
  chanceOf,
  favouredSide,
  MOVE_MIN,
  sheetChance,
  type BooksCheck,
  type Group,
  type HistoryCheck,
  type Rate,
  type TrackLine,
  type TrackPayload,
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
      <span className="inline-flex items-center gap-1 text-[12px] text-[var(--fg-muted)]">
        <CircleHelp size={13} style={{ color: "var(--fg-dim)" }} aria-hidden /> Too few lines to judge yet
      </span>
    );
  }
  if (rate.low > bar || rate.high < bar) {
    const above = rate.low > bar;
    const Icon = above ? CheckCircle2 : XCircle;
    return (
      <span className="inline-flex items-center gap-1 text-[12px] text-[var(--fg-muted)]">
        <Icon size={13} style={{ color: above ? "var(--good)" : "var(--critical)" }} aria-hidden /> {above ? words[0] : words[1]}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[12px] text-[var(--fg-muted)]">
      <CircleHelp size={13} style={{ color: "var(--fg-dim)" }} aria-hidden /> {neutral ?? `Not clear yet: the 95% range spans ${pct(bar)}`}
    </span>
  );
}

function Tile({ title, rate, said, children }: { title: string; rate: Rate | null; said: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-4 py-3">
      <div className="text-[11.5px] font-medium uppercase tracking-wide text-[var(--fg-dim)]">{title}</div>
      {rate ? (
        <>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="num text-[24px] font-semibold text-[var(--fg)]">{pct(rate.actual)}</span>
            <span className="text-[12.5px] text-[var(--fg-muted)]">hit</span>
          </div>
          <div className="text-[12px] text-[var(--fg-muted)]">
            {said} <span className="num text-[var(--fg)]">{pct(rate.predicted)}</span> · <span className="num">{rate.n}</span> line{rate.n === 1 ? "" : "s"} ·
            95% range <span className="num">{pct(rate.low, 0)}–{pct(rate.high, 0)}</span>
          </div>
        </>
      ) : (
        <div className="mt-1 text-[13px] text-[var(--fg-muted)]">None graded yet</div>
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
            <th className="r">Market said</th>
            <th className="r">Hit</th>
            <th className="r">Difference</th>
            <th className="r">95% range</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((g) => (
            <tr key={g.label}>
              <td>{g.label}</td>
              <td className="r num">{g.n}</td>
              <td className="r num">{pct(g.predicted)}</td>
              <td className="r num text-[var(--fg)]">{pct(g.actual)}</td>
              <td className="r num">{points(g.actual - g.predicted)}</td>
              <td className="r num text-[var(--fg-muted)]">
                {pct(g.low, 0)}–{pct(g.high, 0)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Lines needed before the log-loss comparison says which is better. */
const MIN_LOSS_JUDGE = 300;

function HistoryCard({ h }: { h: HistoryCheck }) {
  const rows: [string, number][] = [
    ["Market alone", h.market],
    ["The desk's blend (market counted twice)", h.blend],
    ["Player history alone", h.history],
  ];
  const gain = (h.market - h.blend) / h.market;
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)]">
      <div className="border-b border-[var(--border)] px-4 py-2.5">
        <div className="text-[13px] font-medium">Does the player&apos;s own history add anything?</div>
        <p className="mt-0.5 max-w-[80ch] text-[12px] leading-relaxed text-[var(--fg-muted)]">
          When a line is graded, the desk also works out what the player&apos;s earlier games said (the history model on player pages). If history
          helps, lines where it agreed with the market should hit more often than lines where it didn&apos;t, and the blend should score better than the
          market alone.
        </p>
      </div>
      <div className="grid gap-3 p-3 md:grid-cols-2">
        <Tile title="History agreed with the market" rate={h.agree} said="Market said" />
        <Tile title="History leaned the other way" rate={h.disagree} said="Market said" />
      </div>
      <div className="overflow-x-auto">
        <table className="desk-table">
          <thead>
            <tr>
              <th>Prediction error ({h.n} lines)</th>
              <th className="r">Log loss</th>
              <th className="r">vs market</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, v]) => (
              <tr key={label}>
                <td>{label}</td>
                <td className="r num">{v.toFixed(4)}</td>
                <td className="r text-[var(--fg-muted)]">
                  {label === "Market alone" ? (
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
      <p className="px-4 py-2.5 text-[12px] text-[var(--fg-muted)]">
        {h.n < MIN_LOSS_JUDGE
          ? `Lower is better. Differences this small need about ${MIN_LOSS_JUDGE} lines before they mean anything.`
          : gain > 0.001
            ? "Lower is better: blending in history beats the market alone so far."
            : gain < -0.001
              ? "Lower is better: so far history makes the market's price worse, so lean on the market."
              : "Lower is better: so far history neither helps nor hurts the market's price."}
      </p>
    </div>
  );
}

function BooksCard({ b }: { b: BooksCheck }) {
  const rows: [string, number][] = [
    ["Cheat sheet's books alone", b.sheet],
    ["Extra books alone", b.extra],
    ["Both together (the desk's price)", b.blend],
  ];
  const best = rows.reduce((m, r) => (r[1] < m[1] ? r : m));
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)]">
      <div className="border-b border-[var(--border)] px-4 py-2.5">
        <div className="text-[13px] font-medium">Do the extra books make the price better?</div>
        <p className="mt-0.5 max-w-[80ch] text-[12px] leading-relaxed text-[var(--fg-muted)]">
          On lines both priced, the desk keeps what the cheat sheet&apos;s books said and what the extra books (SportsGameOdds and OddsPapi) said, apart
          and together. If the extra books help, the price with both should score better than the sheet alone.
        </p>
      </div>
      <div className="grid gap-3 p-3 md:grid-cols-2">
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
      <p className="px-4 py-2.5 text-[12px] text-[var(--fg-muted)]">
        {b.n < MIN_LOSS_JUDGE
          ? `Lower is better. Differences this small need about ${MIN_LOSS_JUDGE} lines before they mean anything.`
          : best[0] === rows[0][0]
            ? "Lower is better: so far the extra books don't improve on the cheat sheet's own books. Setting their weights to 0 in Settings would leave them out."
            : `Lower is better: so far "${best[0].toLowerCase()}" scores best.`}
      </p>
    </div>
  );
}

function RecentTable({ lines }: { lines: TrackLine[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="desk-table">
        <thead>
          <tr>
            <th>Pick the market favoured</th>
            <th>Game</th>
            <th className="r">Market</th>
            <th className="r">Books</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => {
            const side = favouredSide(l);
            const now = chanceOf(l.last, side);
            // Moves compare the cheat sheet's own books, so extra books joining never reads as a move.
            const sheetNow = sheetChance(l.last, side);
            const sheetThen = sheetChance(l.first, side);
            const moved = sheetNow != null && sheetThen != null && Math.abs(sheetNow - sheetThen) >= MOVE_MIN;
            const result = l.result === "push" ? "push" : l.result === side ? "hit" : "miss";
            return (
              <tr key={l.key}>
                <td className="min-w-[220px]">
                  <span className="text-[var(--fg)]">{l.player}</span> {side === "over" ? "More" : "Less"} <span className="num">{l.line}</span> {l.stat}
                  {l.tier !== "standard" ? <span className="text-[var(--fg-dim)]"> ({l.tier})</span> : null}
                </td>
                <td className="whitespace-nowrap text-[12px] text-[var(--fg-muted)]">
                  {l.league} · {l.team ?? "?"} vs {l.opponent ?? "?"} · {startTime(l.startsAt)}
                </td>
                <td className="r num whitespace-nowrap">
                  {pct(now)}
                  {moved ? (
                    <div className="text-[11px] text-[var(--fg-dim)]" title={`First saved at ${timeOfDay(l.first.at)}; moves compare the cheat sheet's own books`}>
                      {l.last.extra === undefined ? `from ${pct(sheetThen)}` : `sheet ${pct(sheetThen)} → ${pct(sheetNow)}`}
                    </div>
                  ) : null}
                </td>
                <td className="r num">{l.last.books}</td>
                <td>
                  <ResultBadge result={result} actual={l.actual} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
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

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-[18px] font-semibold">
          <Target size={17} className="text-[var(--accent)]" aria-hidden /> Track record
        </h1>
        <p className="max-w-[80ch] text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
          Every line the free cheat sheet prices is saved while the desk is open (the first and last price before the game), then graded from ESPN
          box scores once the game is over (NBA, NFL and NHL; free). It checks what everything else here rests on: whether the market&apos;s chances
          come true, and whether picks above the break-even win often enough to profit.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px]">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Range">
          {RANGES.map(([v, label]) => (
            <button
              key={v}
              onClick={() => setRange(v)}
              aria-pressed={range === v}
              className={cn(
                "rounded border px-2 py-0.5 text-[11.5px]",
                range === v ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--fg)]" : "border-[var(--border)] text-[var(--fg-muted)]",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <Select value={league} onChange={(e) => setLeague(e.target.value)} className="h-8 w-auto text-[12.5px]" aria-label="League">
          <option value="all">All leagues</option>
          {(data?.leagues ?? []).map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </Select>
        <Select value={String(minBooks)} onChange={(e) => setMinBooks(Number(e.target.value))} className="h-8 w-auto text-[12.5px]" aria-label="Books">
          <option value="1">Any number of books</option>
          <option value="2">2 or more books (what Pick of the Day uses)</option>
          <option value="3">3 or more books</option>
        </Select>
        <label className="flex items-center gap-1.5 text-[var(--fg-muted)]" title="Leave out lines PrizePicks marks odds-adjusted">
          <input type="checkbox" checked={stdOnly} onChange={(e) => setStdOnly(e.target.checked)} />
          Standard payout only
        </label>
      </div>

      {error ? (
        <p role="alert" className="text-[13px] text-[var(--neg)]">
          {error}
        </p>
      ) : null}

      {data && r ? (
        <div className={cn("space-y-4 transition-opacity", refreshing && "opacity-60")}>
          <p role="status" className="text-[12.5px] text-[var(--fg-muted)]">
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
            <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-4 py-4 text-[13px] leading-relaxed text-[var(--fg-muted)]">
              {data.firstDay
                ? "No results yet. Lines are graded after their games end, so the first results show up once today's games are final. Keep the desk open now and then (the Board reads the cheat sheet every 10 minutes) so more lines are saved."
                : "The desk saves the cheat sheet's prices each time it reads them (every 10 minutes while a page is open), so this fills itself in. Open the Board to start."}
            </div>
          ) : (
            <>
              <div className="grid gap-3 md:grid-cols-3">
                <Tile title="The side the market favoured" rate={r.overall} said="Market said">
                  <Verdict
                    rate={r.overall}
                    bar={r.overall?.predicted ?? 0.5}
                    words={["Hits more often than the market said", "Hits less often than the market said"]}
                    neutral="In line with the market's chances (inside the 95% range)"
                  />
                </Tile>
                <Tile title={`Priced at ${pct(r.threshold)} or better`} rate={r.playable} said="Market said">
                  <Verdict rate={r.playable} bar={r.threshold} words={["Beating the 2-pick break-even", "Below the 2-pick break-even"]} />
                </Tile>
                <Tile title={`Lines the market moved on (${Math.round(MOVE_MIN * 100)}+ points)`} rate={r.moved} said="From the side it moved to, it said">
                  <span className="text-[12px] text-[var(--fg-dim)]">If these hit more than the market said, late moves keep going.</span>
                </Tile>
              </div>

              <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)]">
                <div className="border-b border-[var(--border)] px-4 py-2.5">
                  <div className="text-[13px] font-medium">Do the market&apos;s chances come true?</div>
                  <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--fg-muted)]">
                    Each dot is a band of lines by the chance the market gave its favoured side. On the diagonal, they hit as often as priced; above the
                    break-even line, often enough to profit at the standard 2-pick payout. Bars show the 95% range: with few lines they&apos;re wide.
                  </p>
                </div>
                <div className="px-2 pt-3">
                  <CalibrationChart buckets={r.calibration} threshold={r.threshold} />
                </div>
                <GroupTable
                  title="Priced"
                  rows={r.calibration.map((b) => ({ ...b, label: `${pct(b.lo, 1)}–${b.hi >= 1 ? "100%" : pct(b.hi, 1)}` }))}
                />
              </div>

              <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)]">
                <div className="border-b border-[var(--border)] px-4 py-2.5 text-[13px] font-medium">Where the market is right, and where it isn&apos;t</div>
                <div className="space-y-1">
                  <GroupTable title="League" rows={r.byLeague} />
                  <GroupTable title="Side" rows={r.bySide} />
                  <GroupTable title="Books behind the price" rows={r.byBooks} />
                  <GroupTable title="Payout" rows={r.byPayout} />
                  <GroupTable title="Stat" rows={r.byStat} />
                </div>
              </div>

              {r.history ? <HistoryCard h={r.history} /> : null}
              {r.books ? <BooksCard b={r.books} /> : null}

              <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)]">
                <div className="border-b border-[var(--border)] px-4 py-2.5 text-[13px] font-medium">Latest graded lines</div>
                <RecentTable lines={data.recent} />
              </div>
            </>
          )}

          <p className="max-w-[80ch] text-[11.5px] leading-relaxed text-[var(--fg-dim)]">
            Prices are the free cheat sheet&apos;s no-vig chances (with the extra books folded in when their keys are set), the same ones Pick of the Day
            and Best entry use; market moves compare the sheet&apos;s own books only. When PrizePicks moves a number during
            the day, only the last one counts. Results come from ESPN box scores. Lines are saved only while the desk is open, so a quiet day saves fewer.
            A hit rate needs a few hundred lines before it means much; the 95% range says how sure it is. See also the{" "}
            <Link className="link" href="/ledger">
              Ledger
            </Link>{" "}
            for your own bets.
          </p>
        </div>
      ) : !error ? (
        <p className="text-[13px] text-[var(--fg-muted)]">Loading…</p>
      ) : null}
    </div>
  );
}
