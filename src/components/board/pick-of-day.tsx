"use client";

import { Check, ChevronDown, ChevronRight, Lock, Plus, RefreshCw, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { BehindBadge } from "@/components/board/behind-badge";
import { ExtraBooksPill } from "@/components/board/extra-books-pill";
import { PlayerHistory } from "@/components/research/player-history";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { StatusPill } from "@/components/ui/status";
import { behindOf, behindStory } from "@/lib/behind";
import { SHEET_ROW } from "@/lib/client/candidates";
import { usePickHistory, type SheetCheck, type SlipLeg } from "@/lib/client/desk";
import { useAutoGrade } from "@/lib/client/grade";
import { ago, ageSeconds, clock, dayLabel, lineFreshness, pct, signedPct, stamp, startTime, timeOfDay } from "@/lib/format";
import {
  activeRecord,
  alreadyLocked,
  booksBehind,
  choosePick,
  confidenceOf,
  countedOf,
  findPartner,
  kindOf,
  lockWait,
  marketMove,
  marketSummary,
  PICK_DEFAULTS,
  propKey,
  recordFrom,
  trackRecord,
  type MissReason,
  type PickCandidate,
  type MarketSummary,
  type PickConfidence,
  type PickOutcome,
  type PickRecordLeg,
  type PickResult,
} from "@/lib/pick";
import { ageShare } from "@/lib/pricing/fresh";
import { findEntry } from "@/lib/pricing/pickem";
import { noisePoints } from "@/lib/pricing/trust";
import { MOVE_MIN } from "@/lib/track";
import type { CheatSheetPayload, PayoutTable, Side } from "@/lib/types";
import { bookLabel } from "@/lib/types";
import { cn } from "@/lib/utils";

const STANDARD_PAIR_BE = 0.57735;
const STANDARD_PAIR_PAYOUT = 3;

const sideWord = (s: Side) => (s === "over" ? "More" : "Less");
const legKey = (l: PickRecordLeg) => `${propKey(l.player, l.stat, l.line)}|${l.side}`;
const lastName = (name: string) => name.split(" ").slice(-1)[0] ?? name;

function listBooks(books: string[]): string {
  const names = books.map(bookLabel);
  if (names.length <= 1) return names[0] ?? "no book";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function missText(reason: MissReason | null, c: PickCandidate & { priceAgeSec: number | null }, threshold: number, now: number): string {
  switch (reason) {
    case "one_book":
      return `only ${bookLabel(c.books[0] ?? "")} prices it, so there's nothing to confirm it`;
    case "no_books":
      return "no book prices it";
    case "stale_prices":
      return `its prices are from ${ago(c.priceAgeSec)}, too old this close to the start`;
    case "price_time_unknown":
      return "its price time is unknown";
    case "old_line":
      return `the books now hang ${c.number} and PrizePicks' ${c.line} was last seen ${ago(ageSeconds(c.lineAsOf, now))}, so it may have moved too`;
    case "below_threshold":
      return `${((threshold - countedOf(c)) * 100).toFixed(1)} points short of the bar${c.basis === "sheet" ? ", as only the free cheat sheet prices it" : ""}`;
    default:
      return "it doesn't qualify";
  }
}

/** One line on why nothing qualified, e.g. "4 reach 57.7% but only one book prices them". */
function whyNoPick(outcome: PickOutcome, threshold: number): string {
  const m = outcome.misses;
  const parts: string[] = [];
  if (m.one_book + m.no_books > 0) parts.push(`${m.one_book + m.no_books} priced by one book only`);
  if (m.stale_prices + m.price_time_unknown > 0) parts.push(`${m.stale_prices + m.price_time_unknown} with prices too old for their start time`);
  if (m.old_line > 0) parts.push(`${m.old_line} where the books moved and PrizePicks' number hasn't been seen since`);
  if (m.below_threshold > 0) parts.push(`${m.below_threshold} under ${pct(threshold)} after price noise`);
  return `${outcome.considered} lines checked: ${parts.join(", ") || "none qualify"}.`;
}

/**
 * Why picks are scarce on a given day: PrizePicks marks most lines the books
 * favor as odds-adjusted (they may pay less), and the standard ones are close
 * to coin flips. Shown when it explains an empty or weak card.
 */
function MarketNote({ m, threshold }: { m: MarketSummary | null; threshold: number }) {
  if (!m || m.trusted === 0) return null;
  const std = m.trusted - m.adjusted;
  return (
    <p className="text-[12px] leading-relaxed text-[var(--fg-dim)]">
      Today&apos;s board: of the <span className="num">{m.trusted}</span> lines two or more books price,{" "}
      PrizePicks marks <span className="num">{m.adjusted}</span> odds-adjusted (they may pay less than standard)
      {std > 0 && m.bestStandard != null ? (
        <>
          , and the best of the <span className="num">{std}</span> standard ones counts{" "}
          <span className="num">{pct(m.bestStandard)}</span> after price noise
        </>
      ) : (
        ", and none are standard"
      )}
      . A standard 2-pick needs <span className="num">{pct(threshold)}</span> a pick
      {m.adjusted > 0 && m.bestAdjusted != null && m.bestAdjusted >= threshold
        ? "; an odds-adjusted line can still be worth it if the app's payout meets the \"worth it at\" number."
        : "."}
    </p>
  );
}

function ConfidenceMeter({ level }: { level: PickConfidence }) {
  const filled = level === "high" ? 3 : level === "medium" ? 2 : 1;
  const word = level === "high" ? "High" : level === "medium" ? "Medium" : "Low";
  return (
    <div className="flex items-center gap-2" title="Books agreeing, cushion over break-even, and how recent the prices are">
      <div className="flex items-end gap-[3px]" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="w-[6px] rounded-sm"
            style={{ height: 8 + i * 5, background: i < filled ? "var(--accent)" : "var(--panel-3)" }}
          />
        ))}
      </div>
      <span className="text-[12.5px] text-[var(--fg)]">{word} confidence</span>
    </div>
  );
}

/** The second pick, at the chance the pair's math uses. */
function LegLine({ leg, counted }: { leg: PickRecordLeg; counted: number }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <span className="text-[var(--fg)]">{leg.player}</span>
      <span className="num text-[var(--fg)]">
        {sideWord(leg.side)} {leg.line} {leg.stat}
      </span>
      <span className="num text-[var(--fg-muted)]" title="The chance the desk counts: the market's less its noise">
        {pct(counted)}
      </span>
      <span className="text-[11.5px] text-[var(--fg-dim)]">
        {leg.league} · {leg.team ?? "?"} vs {leg.opponent ?? "?"} · {startTime(leg.startsAt)}
      </span>
    </div>
  );
}

export function PickOfDay({
  cheat,
  cheatLoading,
  onReloadCheat,
  lastCheck,
  payouts,
  candidates,
  boardsReady,
  now,
  inSlip,
  addToSlip,
}: {
  cheat: CheatSheetPayload | null;
  cheatLoading: boolean;
  onReloadCheat: () => void;
  /** What the last "Check again" found. */
  lastCheck: SheetCheck | null;
  payouts: PayoutTable;
  /** Every priced line from saved boards and the free cheat sheet. */
  candidates: PickCandidate[];
  /** Saved boards have been read (a lean waits for every source). */
  boardsReady: boolean;
  now: number;
  inSlip: (id: string) => boolean;
  addToSlip: (leg: SlipLeg) => void;
}) {
  const history = usePickHistory();
  const [showHistory, setShowHistory] = useState(false);

  const pair = findEntry(payouts, "power-2");
  const threshold = pair?.breakEven ?? STANDARD_PAIR_BE;
  const pairPayout = pair?.payouts.find((p) => p.hits === 2)?.multiplier ?? STANDARD_PAIR_PAYOUT;

  const outcome = useMemo(
    () => choosePick(candidates, { now, threshold, pairMultiplier: pairPayout }),
    [candidates, now, threshold, pairPayout],
  );

  const flex6 = findEntry(payouts, "flex-6")?.breakEven ?? null;

  // The day's first pick (or, when none qualifies, its first lean) is locked so the
  // track record can't be rewritten later.
  const pending = useMemo(() => {
    if (!now) return null;
    const rec = recordFrom(outcome, threshold, new Date(now).toISOString());
    return rec && !alreadyLocked(history.records, rec) ? rec : null;
  }, [outcome, threshold, now, history.records]);

  const { hydrated, lock, autoGrade, noteClose } = history;
  // Results fill in from ESPN box scores once each game is over.
  const grading = useAutoGrade(history.records, hydrated, now, autoGrade);
  const waiting = pending
    ? lockWait(pending, {
        loaded: Boolean(cheat) && !cheatLoading && boardsReady,
        booksOn: cheat?.books?.sources.some((s) => s.configured) ?? false,
        booksReading: cheat?.books?.refreshing === true,
      })
    : null;
  useEffect(() => {
    if (hydrated && pending && !waiting) lock(pending);
  }, [hydrated, lock, pending, waiting]);

  const shown = now ? activeRecord(pending ? [pending, ...history.records] : history.records, now) : null;
  const active = shown && shown !== pending ? shown : null;
  const isLean = shown ? kindOf(shown) === "lean" : false;
  const byKey = useMemo(() => new Map(candidates.map((c) => [c.key, c])), [candidates]);
  const live = shown ? byKey.get(shown.key) ?? null : null;
  // Only the free cheat sheet prices it: its chance counts for about a quarter.
  const sheetOnly = (live ? live.basis : shown?.basis) === "sheet";
  // The books have moved past PrizePicks' number (or their price has moved at it).
  const behind = live && shown ? behindOf({ side: shown.side, chance: live.fair, line: shown.line, number: live.number, opened: live.opened }) : null;
  const behindText =
    behind && live && shown ? behindStory(behind, { line: shown.line, lineAsOf: live.lineAsOf, pricesAsOf: live.pricesAsOf, now }) : null;
  // How far the market moved on this side: since the books opened when they say where, else since the desk first
  // saved the line. The same books both times, so one joining or dropping out never looks like a move.
  const sideOf = (over: number) => (shown?.side === "over" ? over : 1 - over);
  const drift = live?.opened
    ? { from: sideOf(live.opened.over), to: sideOf(live.opened.now), since: "since the books opened" }
    : live?.open && live.source === "cheatsheet"
      ? { from: live.open.fair, to: live.open.to ?? live.fair, since: `since ${timeOfDay(live.open.at)}` }
      : null;
  const livePartner = shown?.partner ? byKey.get(legKey(shown.partner)) ?? null : null;
  const opts = useMemo(() => ({ now, threshold, pairMultiplier: pairPayout }), [now, threshold, pairPayout]);
  const market = useMemo(() => (now ? marketSummary(candidates, opts) : null), [candidates, opts, now]);

  // The newest pre-game price of every open record is kept as its "close", to see whether the market moved toward it.
  // Like with like: a pick the books priced is followed by the books, never by the cheat sheet.
  const records = history.records;
  useEffect(() => {
    if (!hydrated || !now) return;
    const updates = records.flatMap((r) => {
      const c = r.result === "open" ? byKey.get(r.key) : undefined;
      return c && c.basis === r.basis ? [{ id: r.id, fair: c.fair, pricesAsOf: c.pricesAsOf }] : [];
    });
    if (updates.length) noteClose(updates, now);
  }, [hydrated, records, byKey, now, noteClose]);

  const record = trackRecord(history.records.filter((r) => kindOf(r) === "pick"));
  const moved = marketMove(history.records, now);
  const leanRecord = trackRecord(history.records.filter((r) => kindOf(r) === "lean"));
  const recent = history.records.slice(0, 14);

  const sheetAsOf = (cheat?.sheets ?? [])
    .map((s) => s.pricesAsOf)
    .filter((t): t is string => Boolean(t))
    .sort()
    .pop() ?? null;
  const sheetAge = now ? ageSeconds(sheetAsOf, now) : null;
  const sheetErrors = (cheat?.sheets ?? []).filter((s) => s.error && s.rows.length === 0).length;

  // ---- current numbers for the shown pick (live when still on the board, else as locked)
  const fair = live?.fair ?? shown?.fair ?? 0;
  // What the pick is judged by: the market's chance less the noise in its prices.
  // Records locked before the desk counted one have none: they're judged on the market's chance.
  const count = live ? countedOf(live) : (shown?.counted ?? null);
  const judged = count ?? fair;
  const noise = live?.se != null && !sheetOnly ? noisePoints(fair, live.se) : null;
  const books = live?.books ?? shown?.books ?? [];
  const priceAge = live && now ? ageSeconds(live.pricesAsOf, now) : null;
  const cushion = judged - (shown?.threshold ?? threshold);
  // How much of its usable time the price has used up: past half, it's worth checking again.
  const priceShare = live && now ? ageShare(live.pricesAsOf, live.startsAt, now) : null;
  const confidence: PickConfidence = live ? confidenceOf(booksBehind(live), cushion, priceShare) : shown?.confidence ?? "low";
  const adjusted = live?.adjusted ?? shown?.adjusted ?? null;
  const started = shown?.startsAt && now ? Date.parse(shown.startsAt) <= now : false;
  const startsInMin = shown?.startsAt && now ? (Date.parse(shown.startsAt) - now) / 60000 : null;
  // A pick locked without a partner gets a live suggestion from another game.
  const suggestion = useMemo(
    () => (shown && !shown.partner && !started && now ? findPartner(shown, candidates, opts) : null),
    [shown, started, now, candidates, opts],
  );
  const partnerLeg: PickRecordLeg | null = shown?.partner ?? suggestion?.partner ?? null;
  const partnerFair = livePartner?.fair ?? shown?.partner?.fair ?? suggestion?.partner.fair ?? null;
  const partnerCount = livePartner
    ? countedOf(livePartner)
    : shown?.partner
      ? (shown.partner.counted ?? shown.partner.fair)
      : suggestion
        ? countedOf(suggestion.partner)
        : null;
  const bothHit = partnerCount != null ? judged * partnerCount : null;
  // Lines only on the free cheat sheet go in the slip too.
  const rowId = live?.rowId ?? shown?.rowId ?? (shown ? `${SHEET_ROW}${shown.key}` : null);
  const partnerRowId =
    livePartner?.rowId ?? shown?.partner?.rowId ?? suggestion?.partner.rowId ?? (partnerLeg ? `${SHEET_ROW}${legKey(partnerLeg)}` : null);
  const pickSlipId = rowId && shown ? `${rowId}:${shown.side}` : null;
  const partnerSlipId = partnerRowId && partnerLeg ? `${partnerRowId}:${partnerLeg.side}` : null;
  const allInSlip = Boolean(pickSlipId && inSlip(pickSlipId) && (!partnerSlipId || inSlip(partnerSlipId)));

  function slipLeg(leg: PickRecordLeg, id: string, rid: string, f: number): SlipLeg {
    return {
      id,
      rowId: rid,
      league: leg.league,
      side: leg.side,
      player: leg.player,
      team: leg.team,
      opponent: leg.opponent,
      stat: leg.stat,
      line: leg.line,
      tier: "standard",
      fixtureId: null,
      startsAt: leg.startsAt,
      fairAtAdd: f,
      addedAt: new Date().toISOString(),
    };
  }

  function addPickToSlip() {
    if (!shown || !pickSlipId || !rowId) return;
    if (!inSlip(pickSlipId)) addToSlip(slipLeg(shown, pickSlipId, rowId, fair));
    if (partnerLeg && partnerSlipId && partnerRowId && partnerFair != null && !inSlip(partnerSlipId)) {
      addToSlip(slipLeg(partnerLeg, partnerSlipId, partnerRowId, partnerFair));
    }
  }

  return (
    <section
      aria-labelledby="potd-title"
      className="rounded-lg border border-[var(--accent)]/40 bg-[var(--panel)]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--border)] px-4 py-2.5">
        <Sparkles size={15} className="text-[var(--accent)]" aria-hidden />
        <h2 id="potd-title" className="text-[14px] font-semibold text-[var(--fg)]">
          Pick of the Day
        </h2>
        {shown ? <span className="text-[12.5px] text-[var(--fg-muted)]">{dayLabel(shown.startsAt)}</span> : null}
        {isLean ? (
          <Badge tone="outline" title="Nothing clears the break-even bar, so this is the safest line instead">
            Lean · no pick clears the bar
          </Badge>
        ) : null}
        {active ? (
          <span className="inline-flex items-center gap-1 text-[11.5px] text-[var(--fg-dim)]" title="The first pick (or lean) of each game day is saved so the track record stays honest">
            <Lock size={11} aria-hidden /> Locked {stamp(active.lockedAt)}
          </span>
        ) : shown && (waiting === "books_reading" || waiting === "sheet_only") ? (
          <span
            className="text-[11.5px] text-[var(--fg-dim)]"
            title={
              waiting === "books_reading"
                ? "The sportsbooks' prices are being read and could change this, so it isn't saved to the track record yet"
                : "A line only the free cheat sheet prices is close to a coin flip, so it isn't saved to the track record. If the sportsbooks price a better one today, that one is."
            }
          >
            Not locked yet: {waiting === "books_reading" ? "reading the sportsbooks" : "only the cheat sheet prices it"}
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-3">
          <StatusPill
            state={lineFreshness(sheetAge)}
            label={sheetAsOf ? `Cheat sheet ${ago(sheetAge)}` : cheatLoading ? "Loading lines" : "No cheat sheet"}
            title={sheetAsOf ? `The free cheat sheet's lines and prices as of ${clock(sheetAsOf)} (5–10 min behind)` : undefined}
          />
          <ExtraBooksPill health={cheat?.books} now={now} />
          <Button size="sm" variant="ghost" className="h-7 px-2 text-[11.5px]" disabled={cheatLoading} onClick={onReloadCheat}>
            <RefreshCw size={12} className={cheatLoading ? "animate-spin" : undefined} />
            Check again · free
          </Button>
        </div>
      </div>
      {lastCheck && !cheatLoading ? (
        <div role="status" className="border-b border-[var(--border)] px-4 py-2 text-[12px] text-[var(--fg-muted)]">
          {lastCheck.failed
            ? "Couldn't reach the cheat sheet just now, so these are the last prices it sent."
            : lastCheck.after !== lastCheck.before
              ? `Updated at ${timeOfDay(lastCheck.at)}: new prices from ${timeOfDay(lastCheck.after)}.`
              : `Checked at ${timeOfDay(lastCheck.at)}: no newer prices yet. The free sheet posts new prices about every 10 minutes; its latest are from ${timeOfDay(lastCheck.after)}${
                  sheetAge != null && sheetAge > 20 * 60 ? ", so it's running late" : ""
                }.`}
          {active ? " Today's pick stays locked so the track record is honest; its live price below uses the newest prices." : null}
        </div>
      ) : null}

      <div className="px-4 py-4">
        {!now || (cheatLoading && !cheat) ? (
          <div className="text-[13px] text-[var(--fg-dim)]">Looking for today&apos;s pick…</div>
        ) : shown ? (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            {/* The pick */}
            <div className="space-y-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="outline">{shown.league}</Badge>
                  <span className="text-[12px] text-[var(--fg-dim)]">
                    {shown.team ?? "?"} vs {shown.opponent ?? "?"} · {started ? "started" : startTime(shown.startsAt)}
                  </span>
                </div>
                <div className="mt-1.5 text-[20px] font-semibold leading-tight text-[var(--fg)]">{shown.player}</div>
                <div className="num text-[16px] text-[var(--fg)]">
                  {sideWord(shown.side)} {shown.line} {shown.stat}
                </div>
                {behind && live && !started ? (
                  <BehindBadge b={behind} line={shown.line} lineAsOf={live.lineAsOf} pricesAsOf={live.pricesAsOf} now={now} className="mt-1" />
                ) : null}
              </div>

              <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
                <div>
                  <div className="text-[44px] font-semibold leading-none text-[var(--fg)]">{pct(fair, 0)}</div>
                  <div className="mt-1 text-[11.5px] text-[var(--fg-dim)]">
                    chance to hit, by {sheetOnly ? "the free cheat sheet" : "the betting market"}
                  </div>
                  {count != null ? (
                    <div
                      className="mt-0.5 text-[11.5px] text-[var(--fg-muted)]"
                      title={
                        sheetOnly
                          ? "The cheat sheet's chances have run high, so the desk keeps about a quarter of its lean. Picks are chosen and judged by this number."
                          : "The market's chance less the noise in its prices: one or two books, or books that disagree, count for less. Picks are chosen and judged by it."
                      }
                    >
                      Counted <span className="num text-[var(--fg)]">{pct(count)}</span>
                      {sheetOnly ? ": no sportsbook has it" : " after price noise"}
                      {noise != null ? <span className="num"> (±{(noise * 100).toFixed(1)} pts)</span> : live ? null : " when locked"}
                    </div>
                  ) : null}
                </div>
                {isLean && cushion < 0 ? (
                  <StatusPill state="warn" label="Below break-even" title="Lean: the market likes it, but not enough to beat the standard payout on its own" />
                ) : (
                  <ConfidenceMeter level={confidence} />
                )}
              </div>

              {isLean ? (
                <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">
                  {active ? "Nothing cleared the bar when this was locked" : "No line clears the bar right now"}, so this is the{" "}
                  <span className="text-[var(--fg)]">lean</span>: the line the desk
                  counts most likely to hit with two or more books behind it. At{" "}
                  <span className="num text-[var(--fg)]">{pct(fair)}</span>
                  {count != null ? (
                    <>
                      {" "}
                      (counted <span className="num">{pct(count)}</span>)
                    </>
                  ) : null}{" "}
                  {cushion < 0 ? (
                    <>
                      it&apos;s <span className="num text-[var(--fg)]">{(-cushion * 100).toFixed(1)}</span> points short of the{" "}
                      <span className="num text-[var(--fg)]">{pct(shown.threshold)}</span> a 2-pick needs at the standard payout
                    </>
                  ) : (
                    <>
                      it now clears the <span className="num text-[var(--fg)]">{pct(shown.threshold)}</span> a 2-pick needs (it was{" "}
                      <span className="num">{pct(shown.fair)}</span> when locked)
                    </>
                  )}
                  {flex6 != null && judged >= flex6 ? (
                    <>
                      . It does clear the 6-pick Flex break-even (<span className="num">{pct(flex6)}</span>), but every extra
                      pick has to be as good.
                    </>
                  ) : (
                    "."
                  )}{" "}
                  Track it, or play it small.
                </p>
              ) : (
              <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">
                {sheetOnly ? "The free cheat sheet puts this at" : "Sportsbooks and exchanges price this at"}{" "}
                <span className="num text-[var(--fg)]">{pct(fair)}</span>
                {count != null ? (
                  <>
                    ; {sheetOnly ? "allowing for how high it runs" : "allowing for noise in those prices"}, the desk counts{" "}
                    <span className="num text-[var(--fg)]">{pct(count)}</span>
                  </>
                ) : null}
                . A 2-pick
                Power or 3-pick Flex needs about <span className="num text-[var(--fg)]">{pct(shown.threshold)}</span> per pick
                at the standard payout,{" "}
                {cushion >= 0 ? (
                  <>
                    so this has a <span className="num text-[var(--fg)]">{(cushion * 100).toFixed(1)}</span>-point cushion.
                  </>
                ) : (
                  <>
                    and this is now <span className="num text-[var(--fg)]">{(-cushion * 100).toFixed(1)}</span> points below
                    that.
                  </>
                )}
                {live && Math.abs(live.fair - shown.fair) >= 0.005
                  ? ` It was ${pct(shown.fair)} when it was locked; prices have moved since.`
                  : ""}
              </p>
              )}
              {isLean && !active ? <p className="text-[12px] text-[var(--fg-dim)]">{whyNoPick(outcome, threshold)}</p> : null}
              {isLean || cushion < 0 ? <MarketNote m={market} threshold={threshold} /> : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <div className="mb-1 text-[11.5px] font-medium uppercase tracking-wide text-[var(--fg-dim)]">{isLean ? "Why this line" : "Why this pick"}</div>
                  <ul className="space-y-1 text-[12.5px] text-[var(--fg-muted)]">
                    {sheetOnly ? null : behindText && !started ? <li>{behindText.text}</li> : null}
                    {sheetOnly ? null : (
                      <li>
                        Priced by {listBooks(books)}
                        {live?.moved && live.number != null && live.number !== shown.line ? (
                          <>
                            , their <span className="num">{live.number}</span> moved to PrizePicks&apos; <span className="num">{shown.line}</span>
                          </>
                        ) : null}
                      </li>
                    )}
                    {live?.lastGames ? (
                      <li>
                        {lastName(shown.player)} went {sideWord(shown.side).toLowerCase()} {shown.line} in{" "}
                        <span className="num">
                          {live.lastHits} of {live.lastGames}
                        </span>{" "}
                        recent games
                      </li>
                    ) : null}
                    {adjusted === false ? <li>Standard payout confirmed</li> : null}
                    {drift && !behindText && drift.to - drift.from >= MOVE_MIN ? (
                      <li>
                        The market moved toward this side {drift.since}:{" "}
                        <span className="num">
                          {pct(drift.from)} → {pct(drift.to)}
                        </span>
                      </li>
                    ) : null}
                    <li>
                      {isLean
                        ? active
                          ? "The safest line with two books behind it when it was locked"
                          : "Highest counted chance of any line with two books behind it"
                        : active
                          ? "The best line that cleared the bar when it was locked"
                          : "Highest counted chance of any line that clears the bar"}
                    </li>
                  </ul>
                </div>
                <div>
                  <div className="mb-1 text-[11.5px] font-medium uppercase tracking-wide text-[var(--fg-dim)]">Watch out</div>
                  <ul className="space-y-1 text-[12.5px] text-[var(--fg-muted)]">
                    {isLean && cushion < 0 ? <li>Below the 2-pick break-even at the standard payout: a lean, not a lock.</li> : null}
                    {adjusted === true ? (
                      <li>PrizePicks marks this line odds-adjusted, so it may pay less than standard. Check the payout the app shows.</li>
                    ) : adjusted == null ? (
                      <li>Payout type unknown (not on the free cheat sheet). Check the payout the app shows.</li>
                    ) : null}
                    {started ? (
                      <li>This game has started, so it can&apos;t be entered now.</li>
                    ) : startsInMin != null && startsInMin < 120 ? (
                      <li>Starts soon: check injury and lineup news first.</li>
                    ) : null}
                    {sheetOnly ? (
                      <li>
                        Only the free cheat sheet prices this ({listBooks(books)}). Lines it called 54% or better hit about half the time, so the desk
                        counts about a quarter of its lean.
                      </li>
                    ) : null}
                    {behindText?.check && !started ? <li>{behindText.check}</li> : null}
                    {priceAge != null && priceShare != null && priceShare > 0.5 ? <li>Prices are from {ago(priceAge)}; lines move, so re-check.</li> : null}
                    {drift && drift.from - drift.to >= MOVE_MIN ? (
                      <li>
                        The market moved away from this side {drift.since}:{" "}
                        <span className="num">
                          {pct(drift.from)} → {pct(drift.to)}
                        </span>
                      </li>
                    ) : null}
                    {!live && !started ? <li>No longer on the board at this number (line moved or pulled).</li> : null}
                    <li>Even at {pct(judged, 0)}, it misses about {Math.round((1 - judged) * 10)} times in 10.</li>
                  </ul>
                </div>
              </div>

              <PlayerHistory
                league={shown.league}
                player={shown.player}
                team={shown.team}
                opponent={shown.opponent}
                stat={shown.stat}
                line={shown.line}
                side={shown.side}
                startsAt={shown.startsAt}
                market={fair}
              />
            </div>

            {/* Make it a 2-pick */}
            <div className="space-y-3 rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-3">
              <div className="text-[12.5px] font-medium text-[var(--fg)]">Make it a 2-pick</div>
              <p className="text-[12px] leading-relaxed text-[var(--fg-dim)]">
                PrizePicks needs at least 2 picks. Both must hit on a 2-pick Power.
              </p>
              {partnerLeg && partnerFair != null && bothHit != null ? (
                <>
                  {suggestion ? (
                    <p className="text-[12px] leading-relaxed text-[var(--fg-muted)]">
                      {suggestion.clears
                        ? "Nothing cleared the bar to pair with this when it was locked; this line does now:"
                        : `No second line clears the bar, so this is the closest: the most likely line with two books behind it in another game, ${((threshold - (partnerCount ?? partnerFair)) * 100).toFixed(1)} points short. It lowers the pair's chance, so only play it if the payout below is met.`}
                    </p>
                  ) : null}
                  <LegLine leg={partnerLeg} counted={partnerCount ?? partnerFair} />
                  <dl className="grid grid-cols-3 gap-2 text-[12px]">
                    <div>
                      <dt className="text-[var(--fg-dim)]" title="The two counted chances multiplied (the market's less price noise): different games don't move together">
                        Both hit
                      </dt>
                      <dd className="num text-[15px] text-[var(--fg)]">{pct(bothHit, 0)}</dd>
                    </div>
                    <div>
                      <dt className="text-[var(--fg-dim)]">At standard {pairPayout}×</dt>
                      <dd className="num text-[15px] text-[var(--fg)]">{signedPct(pairPayout * bothHit - 1)}</dd>
                    </div>
                    <div>
                      <dt className="text-[var(--fg-dim)]">Worth it at</dt>
                      <dd className="num text-[15px] text-[var(--fg)]">{(1 / bothHit).toFixed(2)}× or more</dd>
                    </div>
                  </dl>
                  <p className="text-[12px] leading-relaxed text-[var(--fg-muted)]">
                    Different games, so the two picks don&apos;t move together. If the app shows a payout below{" "}
                    <span className="num text-[var(--fg)]">{(1 / bothHit).toFixed(2)}×</span> for this pair, skip it.
                  </p>
                </>
              ) : (
                <p className="text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
                  {isLean
                    ? "No second line from another game has two books behind it right now."
                    : "No second pick clears the bar right now. A weaker partner lowers your chance of profit, so it's fine to skip today or wait for more lines."}
                </p>
              )}
              {pickSlipId && !started ? (
                <Button size="sm" variant={allInSlip ? "secondary" : "default"} disabled={allInSlip} onClick={addPickToSlip}>
                  {allInSlip ? <Check size={13} /> : <Plus size={13} />}
                  {allInSlip ? "In your slip" : partnerLeg && partnerSlipId ? "Add both to slip" : "Add to slip"}
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="space-y-2 text-[13px] leading-relaxed">
            <div className="text-[16px] font-semibold text-[var(--fg)]">No pick today</div>
            {outcome.considered === 0 ? (
              <p className="text-[var(--fg-muted)]">
                No priced standard lines in the next {PICK_DEFAULTS.horizonHours} hours.
                {sheetErrors > 0 ? " The free cheat sheet didn't load; try again in a minute." : ""}
              </p>
            ) : (
              <p className="text-[var(--fg-muted)]">
                Nothing clears the bar right now. A pick needs at least <span className="num text-[var(--fg)]">{pct(threshold)}</span>,
                two or more books behind it, and prices recent enough for its start time. {whyNoPick(outcome, threshold)}
              </p>
            )}
            <MarketNote m={market} threshold={threshold} />
            {outcome.nearMiss ? (
              <p className="text-[var(--fg-muted)]">
                Closest: <span className="text-[var(--fg)]">{outcome.nearMiss.player}</span>{" "}
                <span className="num text-[var(--fg)]">
                  {sideWord(outcome.nearMiss.side)} {outcome.nearMiss.line} {outcome.nearMiss.stat}
                </span>{" "}
                at <span className="num text-[var(--fg)]">{pct(outcome.nearMiss.fair)}</span> (
                counted <span className="num">{pct(countedOf(outcome.nearMiss))}</span>), but{" "}
                {missText(outcome.nearMissReason, outcome.nearMiss, threshold, now)}.
              </p>
            ) : null}
            <p className="text-[var(--fg-dim)]">
              Passing is a winning move: PrizePicks&apos; margin is built into every pick. Books post more props closer to game
              time, so check back then.
            </p>
          </div>
        )}
      </div>

      {/* Track record */}
      <div className="border-t border-[var(--border)] px-4 py-2.5 text-[12px]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-[var(--fg-muted)]">
            Track record:{" "}
            {record.graded + leanRecord.graded > 0 ? (
              <>
                {[
                  { label: "Picks", t: record },
                  { label: "Leans", t: leanRecord },
                ]
                  .filter(({ t }) => t.graded > 0)
                  .map(({ label, t }, i) => (
                    <span key={label}>
                      {i > 0 ? " · " : ""}
                      {label}{" "}
                      <span className="num text-[var(--fg)]">
                        {t.hits} of {t.graded}
                      </span>{" "}
                      hit ({pct(t.hits / t.graded, 0)}), expected{" "}
                      <span className="num text-[var(--fg)]">{t.expectedHits.toFixed(1)}</span>
                    </span>
                  ))}
                {record.graded + leanRecord.graded < 30 ? " · too few to judge yet" : ""}
              </>
            ) : (
              "nothing graded yet. Each game day's first pick (or lean) is saved here so you can see if it works before betting money."
            )}
          </span>
          {moved.n > 0 ? (
            <span
              className="text-[var(--fg-muted)]"
              title="The last price the desk saw before each game, against the price when the pick was locked. Prices moving toward a pick is the earliest sign it was a good one; it takes far fewer picks to read than wins and losses."
            >
              Market moved toward the pick{" "}
              <span className="num text-[var(--fg)]">
                {moved.toward} of {moved.n}
              </span>
              , against {moved.against} (avg{" "}
              <span className="num text-[var(--fg)]">
                {moved.avg >= 0 ? "+" : "−"}
                {Math.abs(moved.avg * 100).toFixed(1)}
              </span>{" "}
              pts)
            </span>
          ) : null}
          {history.records.length > 0 ? (
            <button className="link inline-flex items-center gap-1" onClick={() => setShowHistory((v) => !v)}>
              {showHistory ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              History ({history.records.length})
            </button>
          ) : null}
          {history.records.length > 0 ? (
            <span className="inline-flex items-center gap-2 text-[11px] text-[var(--fg-dim)]" role="status">
              {grading.running
                ? "Checking box scores…"
                : grading.check
                  ? grading.check.failed
                    ? `Couldn't reach ESPN at ${timeOfDay(grading.check.at)}; will try again.`
                    : `Box scores checked ${timeOfDay(grading.check.at)}${grading.check.graded ? `: ${grading.check.graded} graded` : ""}${
                        grading.check.waiting ? `${grading.check.graded ? "," : ":"} ${grading.check.waiting} waiting` : ""
                      }`
                  : "Results fill in from ESPN box scores after each game."}
              {grading.due > 0 && !grading.running ? (
                <button className="link" onClick={grading.checkNow}>
                  Check results
                </button>
              ) : null}
            </span>
          ) : null}
          <span className="ml-auto text-[11px] text-[var(--fg-dim)]">
            Lines: saved boards and the{" "}
            <a className="link" href={cheat?.sourceUrl ?? "https://prizepicksapi.com/prizepicks-plays-today"} target="_blank" rel="noreferrer">
              {cheat?.attribution ?? "PrizePicks API free cheat sheet"}
            </a>
            . Prices: sportsbooks, the sheet&apos;s own only when none has the line. Data, not advice.
          </span>
        </div>
        {showHistory ? (
          <div className="overflow-x-auto"><table className="desk-table mt-2">
            <thead>
              <tr>
                <th>Game day</th>
                <th>Pick</th>
                <th>Type</th>
                <th className="r">Market chance</th>
                <th>Confidence</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((r) => {
                const gameStarted = now ? Date.parse(r.startsAt ?? "") <= now : false;
                return (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap text-[var(--fg-muted)]">{dayLabel(r.startsAt)}</td>
                    <td className="whitespace-nowrap">
                      {r.player} <span className="num">{sideWord(r.side)} {r.line} {r.stat}</span>{" "}
                      <span className="text-[var(--fg-dim)]">· {r.league}</span>
                    </td>
                    <td className="capitalize text-[var(--fg-muted)]">{kindOf(r)}</td>
                    <td className="r num">{pct(r.fair)}</td>
                    <td className="capitalize text-[var(--fg-muted)]">{kindOf(r) === "lean" ? "—" : r.confidence}</td>
                    <td>
                      <Select
                        aria-label={`Result for ${r.player}`}
                        className={cn("h-7 w-24 text-[12px]", !gameStarted && "opacity-60")}
                        value={r.result}
                        disabled={!gameStarted}
                        title={gameStarted ? undefined : "Grade it once the game has started"}
                        onChange={(e) => history.grade(r.id, e.target.value as PickResult)}
                      >
                        <option value="open">open</option>
                        <option value="hit">hit</option>
                        <option value="miss">miss</option>
                        <option value="push">push</option>
                        <option value="void">void</option>
                      </Select>
                      {r.gradedBy === "auto" && r.gradeNote ? (
                        <div className="mt-0.5 max-w-[220px] text-[11px] text-[var(--fg-dim)]">Auto: {r.gradeNote}</div>
                      ) : r.result === "open" && grading.notes[r.id] ? (
                        <div className="mt-0.5 max-w-[220px] text-[11px] text-[var(--fg-dim)]">{grading.notes[r.id]}</div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        ) : null}
      </div>
    </section>
  );
}
