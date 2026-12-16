"use client";

import { Check, ChevronDown, ChevronRight, Plus } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Fold } from "@/components/ui/fold";
import {
  DEFAULT_MODELS,
  MAX_AI_LINES,
  estimateUsd,
  providerName,
  providerOf,
  type AiPickRecord,
  type AiProvider,
  type AnalystResult,
} from "@/lib/analyst";
import { candidateSlipLeg } from "@/lib/client/candidates";
import type { SlipLeg } from "@/lib/client/desk";
import { ago, ageSeconds, dayLabel, pct, stamp, startTime } from "@/lib/format";
import { countedOf, usableCandidates, type PickCandidate, type TrackRecord } from "@/lib/pick";
import { findEntry } from "@/lib/pricing/pickem";
import type { PayoutTable } from "@/lib/types";
import { cn } from "@/lib/utils";

const STANDARD_PAIR_BE = 0.57735;
const STANDARD_PAIR_PAYOUT = 3;

type Status = {
  enabled: boolean;
  provider: AiProvider | null;
  model: string;
  runsToday: number;
  dailyLimit: number;
  estimate: string | null;
  last: AnalystResult | null;
  track?: { all: TrackRecord; high: TrackRecord; recent: AiPickRecord[] };
};

/** Every pick the AI made, graded from box scores, against what the desk expected. */
function AiTrackRecord({ track }: { track: NonNullable<Status["track"]> }) {
  const [open, setOpen] = useState(false);
  const { all, high, recent } = track;
  if (!all.total) return null;
  const line = (label: string, t: TrackRecord) => (
    <span>
      {label}{" "}
      <span className="num text-[var(--fg)]">
        {t.hits} of {t.graded}
      </span>{" "}
      hit ({pct(t.hits / t.graded, 0)}), expected <span className="num text-[var(--fg)]">{t.expectedHits.toFixed(1)}</span>
    </span>
  );
  return (
    <div className="text-[13px] text-[var(--fg-muted)]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>
          AI track record:{" "}
          {all.graded ? (
            <>
              {line("all picks", all)}
              {high.graded ? <> · {line("high confidence", high)}</> : null}
              {all.graded < 30 ? " · too few to judge yet" : ""}
            </>
          ) : (
            `${all.total} pick${all.total === 1 ? "" : "s"} waiting for results`
          )}
        </span>
        <button className="link inline-flex items-center gap-1" onClick={() => setOpen((v) => !v)}>
          {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          AI picks ({all.total})
        </button>
      </div>
      {open ? (
        <ul className="mt-1.5 space-y-1">
          {recent.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-[var(--fg-dim)]">{dayLabel(r.startsAt)}</span>
              <span className="text-[var(--fg)]">
                {r.player} {r.side === "over" ? "More" : "Less"} {r.line} {r.stat}
              </span>
              <span className="text-[var(--fg-dim)]">
                · {r.confidence} · market {pct(r.fair, 0)}
              </span>
              <span
                className={cn(
                  "font-medium",
                  r.result === "hit" ? "text-[var(--pos)]" : r.result === "miss" ? "text-[var(--neg)]" : "text-[var(--fg-dim)]",
                )}
              >
                {r.result}
              </span>
              {r.gradeNote ? <span className="text-[12px] text-[var(--fg-dim)]">{r.gradeNote}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const side = (c: PickCandidate) => (c.side === "over" ? "More" : "Less");

function LineName({ c }: { c: PickCandidate }) {
  return (
    <>
      <span className="font-medium text-[var(--fg)]">{c.player}</span>{" "}
      <span className="text-[var(--fg-muted)]">
        {side(c)} {c.line} {c.stat}
      </span>
    </>
  );
}

/**
 * Gemini or Claude reads the desk's numbers for today's best-priced lines and
 * gives a second opinion: picks, a pair, traps, or a pass. Off until the
 * server has a key: Gemini's free tier costs nothing, Claude bills per use.
 */
export function AiAnalyst({
  candidates,
  payouts,
  now,
  inSlip,
  addToSlip,
}: {
  candidates: PickCandidate[];
  payouts: PayoutTable;
  now: number;
  inSlip: (id: string) => boolean;
  addToSlip: (leg: SlipLeg) => void;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/analyst", { cache: "no-store" });
      if (res.ok) setStatus((await res.json()) as Status);
    } catch {
      /* the card says it couldn't load */
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const pair = findEntry(payouts, "power-2");
  const breakEven = pair?.breakEven ?? STANDARD_PAIR_BE;
  const pairPayout = pair?.payouts.find((p) => p.hits === 2)?.multiplier ?? STANDARD_PAIR_PAYOUT;
  const lines = useMemo(
    () => (now ? usableCandidates(candidates, { now, threshold: breakEven, pairMultiplier: pairPayout }).slice(0, MAX_AI_LINES) : []),
    [candidates, now, breakEven, pairPayout],
  );

  async function analyze() {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/analyst", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ candidates: lines, breakEven, pairPayout }),
      });
      const body = (await res.json()) as { result?: AnalystResult; error?: { message?: string } };
      if (!res.ok || !body.result) setError(body.error?.message ?? "The analysis failed.");
    } catch {
      setError("Couldn't reach the desk.");
    } finally {
      setRunning(false);
      void load();
    }
  }

  function add(c: PickCandidate) {
    const leg = candidateSlipLeg(c);
    if (!inSlip(leg.id)) addToSlip(leg);
  }

  const last = status?.last ?? null;
  const age = last && now ? ageSeconds(last.observedAt, now) : null;
  const atLimit = status ? status.runsToday >= status.dailyLimit : false;
  const estimate = status ? estimateUsd(status.model, lines.length) : null;
  const gemini = status?.provider === "gemini";
  const name = status?.provider ? providerName(status.provider) : "AI";
  const lastName = last ? providerName(last.provider ?? providerOf(last.model)) : name;

  return (
    <section aria-labelledby="ai-title" className="rounded-xl bg-[var(--panel)]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-3">
        <h2 id="ai-title" className="text-[16px] font-semibold text-[var(--fg)]">
          AI analyst
        </h2>
        <span className="text-[13px] text-[var(--fg-dim)]">A second opinion from {name} on today&apos;s best-priced lines</span>
        {status?.enabled ? (
          <div className="ml-auto flex items-center gap-2">
            <span className="text-[12px] text-[var(--fg-dim)]" title={gemini && estimate ? `About ${estimate} a run if billing is on for the key` : undefined}>
              {gemini ? "free tier · " : ""}
              {status.runsToday}/{status.dailyLimit} today
            </span>
            <Button size="sm" variant="secondary" disabled={running || lines.length === 0 || atLimit} onClick={() => void analyze()}>
              {running ? "Analyzing…" : `Analyze ${lines.length} lines${estimate && !gemini ? ` · about ${estimate}` : ""}`}
            </Button>
          </div>
        ) : null}
      </div>

      <div className="space-y-2 px-4 pb-3 pt-2 text-[13px]">
        {!status ? (
          <div className="text-[var(--fg-dim)]">Checking…</div>
        ) : !status.enabled ? (
          <div className="space-y-1.5 text-[var(--fg-muted)]">
            <p>
              Off. An AI can read every number the desk has on today&apos;s lines (market chance, books, two seasons of history, minutes, rest,
              streaks, home and away, injuries and player news) and argue for a pick, a pair, a pass, and which lines are traps.
            </p>
            <p>
              <span className="text-[var(--fg)]">Free:</span> add <code className="num text-[var(--fg)]">GEMINI_API_KEY=…</code> to{" "}
              <code className="num">.env.local</code> on this PC and restart. Make the key at aistudio.google.com/apikey. Google&apos;s free tier costs
              nothing, but Google may use what&apos;s sent to improve its products; the desk sends only public lines and stats.
            </p>
            <p>
              <span className="text-[var(--fg)]">Or Claude:</span> add <code className="num text-[var(--fg)]">ANTHROPIC_API_KEY=…</code> instead (pay per
              use, about {estimateUsd(DEFAULT_MODELS.claude, MAX_AI_LINES) ?? "a few cents"} a run; separate from a Claude.ai plan). Either way it runs
              only when you press the button, at most {status.dailyLimit} times a day.
            </p>
          </div>
        ) : null}

        {running ? (
          <div className="text-[var(--fg-muted)]">{name} is reading {lines.length} lines with their history. This takes 30–90 seconds.</div>
        ) : null}
        {error ? <div className="text-[var(--neg)]">{error}</div> : null}
        {status?.enabled && lines.length === 0 && !running ? (
          <div className="text-[var(--fg-dim)]">No lines with two or more books and recent prices yet.</div>
        ) : null}
        {status?.track ? <AiTrackRecord track={status.track} /> : null}

        {last ? (
          // A fresh read is open; an old one is out of date, so it waits to be asked for.
          <Fold
            key={last.observedAt}
            open={age != null && age <= 2 * 3600}
            label={<span className="text-[var(--fg)]">{last.verdict === "play" ? "Worth a play" : "Pass today"}</span>}
            aside={`${age != null ? ago(age) : stamp(last.observedAt)}${age != null && age > 2 * 3600 ? " · prices have moved since, run it again for a fresh read" : ""}`}
          >
            <div className="space-y-3 pb-1">
              <p className="max-w-[90ch] text-[14px] leading-relaxed text-[var(--fg)]">{last.summary}</p>

              {last.picks.length ? (
                <ol className="space-y-2.5">
                  {last.picks.map((p, i) => {
                    const leg = candidateSlipLeg(p.candidate);
                    const added = inSlip(leg.id);
                    return (
                      <li key={p.candidate.key} className="rounded-lg bg-[var(--panel-2)] p-3">
                        <div className="flex items-start gap-2">
                          <span className="num text-[var(--fg-dim)]">{i + 1}.</span>
                          <div className="min-w-0 flex-1">
                            <LineName c={p.candidate} />
                            <div className="text-[12px] text-[var(--fg-dim)]">
                              {p.candidate.league} · {p.candidate.team ?? "?"} vs {p.candidate.opponent ?? "?"} · {startTime(p.candidate.startsAt)} ·
                              market <span className="num text-[var(--fg-muted)]">{pct(p.candidate.fair, 0)}</span> · counted{" "}
                              <span className="num text-[var(--fg-muted)]">{pct(countedOf(p.candidate), 0)}</span> ({p.candidate.books.length} books)
                              {p.candidate.adjusted ? " · odds-adjusted" : ""}
                            </div>
                            <div className="mt-1.5 flex flex-wrap items-center gap-2">
                              <Badge tone="muted" className={cn(p.confidence === "high" && "text-[var(--pos)]")}>
                                {p.confidence} confidence
                              </Badge>
                              <Button size="sm" variant="outline" className="h-8" disabled={added} onClick={() => add(p.candidate)}>
                                {added ? <Check size={13} /> : <Plus size={13} />}
                                {added ? "In slip" : "Add to slip"}
                              </Button>
                            </div>
                          </div>
                        </div>
                        <ul className="mt-2 space-y-0.5 text-[13px] text-[var(--fg-muted)]">
                          {p.why.map((s) => (
                            <li key={s}>+ {s}</li>
                          ))}
                          {p.risks.map((s) => (
                            <li key={s}>− {s}</li>
                          ))}
                        </ul>
                      </li>
                    );
                  })}
                </ol>
              ) : null}

              {last.pair ? (
                <div className="rounded-lg bg-[var(--panel-2)] p-3">
                  <div className="mb-1 text-[13px] text-[var(--fg-muted)]">
                    2-pick idea · both hit about{" "}
                    <span className="num text-[var(--fg)]">{pct(countedOf(last.pair.candidates[0]) * countedOf(last.pair.candidates[1]), 0)}</span> by the desk&apos;s count
                  </div>
                  <div className="space-y-0.5">
                    {last.pair.candidates.map((c) => (
                      <div key={c.key}>
                        <LineName c={c} />
                      </div>
                    ))}
                  </div>
                  <p className="mt-1 text-[13px] text-[var(--fg-muted)]">{last.pair.why}</p>
                </div>
              ) : null}

              {last.traps.length ? (
                <div>
                  <div className="mb-1 text-[13px] text-[var(--fg-muted)]">Traps: look good, but the data argues against</div>
                  <ul className="space-y-1 text-[13px]">
                    {last.traps.map((t) => (
                      <li key={t.candidate.key}>
                        <LineName c={t.candidate} /> <span className="text-[var(--fg-muted)]">— {t.why}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="text-[12px] text-[var(--fg-dim)]">
                {last.model} read {last.considered} lines · {stamp(last.observedAt)} · {last.usage.inputTokens.toLocaleString()} in /{" "}
                {last.usage.outputTokens.toLocaleString()} out tokens
                {last.usage.costUsd != null
                  ? (last.provider ?? providerOf(last.model)) === "gemini"
                    ? ` · free on Gemini's free tier (about $${last.usage.costUsd.toFixed(2)} with billing on)`
                    : ` · cost about $${last.usage.costUsd.toFixed(2)}`
                  : ""}
                . {lastName} sees the desk&apos;s numbers plus ESPN&apos;s injury report and player notes, not confirmed lineups or later news:
                check those before you play. A second opinion, not a guarantee.
              </div>
            </div>
          </Fold>
        ) : null}
      </div>
    </section>
  );
}
