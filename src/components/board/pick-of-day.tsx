"use client";

import { Check, ChevronDown, ChevronRight, Lock, Plus, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { BehindBadge } from "@/components/board/behind-badge";
import { ExtraBooksPill } from "@/components/board/extra-books-pill";
import { PlayerHistory } from "@/components/research/player-history";
import { SitPill } from "@/components/research/sit-pill";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Fold } from "@/components/ui/fold";
import { Select } from "@/components/ui/select";
import { StatusPill } from "@/components/ui/status";
import { Term } from "@/components/ui/term";
import { mayNotPlay, sitSentence, whyNotPlay, type Availability } from "@/lib/availability";
import { behindOf, behindStory } from "@/lib/behind";
import type { AvailabilityState } from "@/lib/client/availability";
import type { SheetCheck, SlipLeg } from "@/lib/client/desk";
import { usePickOfDay } from "@/lib/client/pick-of-day";
import { ago, ageSeconds, clock, dayLabel, lineFreshness, pct, signedPct, stamp, startTime, timeOfDay } from "@/lib/format";
import {
  booksBehind,
  booksNeeded,
  confidenceOf,
  countedOf,
  ENOUGH_BOOKS,
  findPartner,
  kindOf,
  marketSummary,
  PICK_DEFAULTS,
  propKey,
  SHEET_ROW,
  wasGood,
  type LockWait,
  type MissReason,
  type PickCandidate,
  type MarketSummary,
  type PickConfidence,
  type PickOutcome,
  type PickRecordLeg,
  type PickResult,
  matchup,
} from "@/lib/pick";
import { changedWords, numberNow } from "@/lib/good-picks";
import { surname } from "@/lib/names";
import { didWords } from "@/lib/plain";
import { ageShare } from "@/lib/pricing/fresh";
import { findEntry } from "@/lib/pricing/pickem";
import { noisePoints } from "@/lib/pricing/trust";
import { MOVE_MIN } from "@/lib/track";
import type { CheatSheetPayload, PayoutTable, Side } from "@/lib/types";
import { bookLabel } from "@/lib/types";
import { cn } from "@/lib/utils";

const sideWord = (s: Side) => (s === "over" ? "More" : "Less");
const legKey = (l: PickRecordLeg) => `${propKey(l.player, l.stat, l.line)}|${l.side}`;

function listBooks(books: string[]): string {
  const names = books.map(bookLabel);
  if (names.length <= 1) return names[0] ?? "no book";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function missText(reason: MissReason | null, c: PickCandidate & { priceAgeSec: number | null }, threshold: number, now: number): string {
  switch (reason) {
    case "one_book":
      return `only ${listBooks(c.books)} ${c.books.length === 1 ? "prices" : "price"} it, and it takes ${booksNeeded(c)} to trust a price`;
    case "no_books":
      return "no book prices it";
    case "stale_prices":
      return `its prices are from ${ago(c.priceAgeSec)}, too old this close to the start`;
    case "price_time_unknown":
      return "its price time is unknown";
    case "moved_since":
      return `PrizePicks' ${c.line} was new${c.since ? ` at ${timeOfDay(c.since)}` : ""}, after the books' prices were read, so it takes newer ones to judge`;
    case "old_line":
      return `PrizePicks' ${c.line} was last seen ${ago(ageSeconds(c.lineAsOf, now))}${
        c.number != null && c.number !== c.line ? `, and the books now hang ${c.number}` : wasGood(c) ? "" : ", before the books' prices moved this way"
      }, so it may have changed`;
    case "may_not_play":
      return c.injury ? `the player is listed ${whyNotPlay(c)}` : whyNotPlay(c);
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
  if (m.one_book + m.no_books > 0) parts.push(`${m.one_book + m.no_books} priced by too few books`);
  if (m.stale_prices + m.price_time_unknown > 0) parts.push(`${m.stale_prices + m.price_time_unknown} with prices too old for their start time`);
  if (m.moved_since > 0) parts.push(`${m.moved_since} with a number newer than the books' prices`);
  if (m.old_line > 0) parts.push(`${m.old_line} where PrizePicks may have changed its number since it was last seen`);
  if (m.may_not_play > 0) parts.push(`${m.may_not_play} on a player who may not play`);
  if (m.below_threshold > 0) parts.push(`${m.below_threshold} under ${pct(threshold)} after price noise`);
  return `${outcome.considered} lines checked: ${parts.join(", ") || "none qualify"}.`;
}

/** Why today's pick isn't saved to the track record yet. */
const NOT_LOCKED: Record<Exclude<LockWait, "loading">, { why: string; title: string }> = {
  books_reading: {
    why: "reading the sportsbooks",
    title: "The sportsbooks' prices are being read and could change this, so it isn't saved to the track record yet",
  },
  injuries_reading: {
    why: "reading the injury report",
    title: "The injury report is being read and could rule this player out, so it isn't saved to the track record yet",
  },
  sheet_only: {
    why: "only the cheat sheet prices it",
    title:
      "A line only the free cheat sheet prices is close to a coin flip, so it isn't saved to the track record. If the sportsbooks price a better one today, that one is.",
  },
};

/**
 * Why picks are scarce on a given day: PrizePicks marks most lines the books
 * favor as odds-adjusted (they may pay less), and the standard ones are close
 * to coin flips. Shown when it explains an empty or weak card.
 */
function MarketNote({ m, threshold }: { m: MarketSummary | null; threshold: number }) {
  if (!m || m.trusted === 0) return null;
  const std = m.trusted - m.adjusted;
  return (
    <p className="text-[13px] leading-relaxed text-[var(--fg-dim)]">
      Today&apos;s board: of the <span className="num">{m.trusted}</span> lines enough books price,{" "}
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
      <span className="text-[13px] text-[var(--fg)]">{word} confidence</span>
    </div>
  );
}

/** The second pick, at the chance the pair's math uses. */
function LegLine({ leg, counted, who }: { leg: PickRecordLeg; counted: number; who: Availability }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <span className="text-[var(--fg)]">{leg.player}</span>
      <SitPill who={who} startsAt={leg.startsAt} className="self-center" />
      <span className="num text-[var(--fg)]">
        {sideWord(leg.side)} {leg.line} {leg.stat}
      </span>
      <span className="num text-[var(--fg-muted)]" title="The chance the desk counts: the market's less its noise">
        {pct(counted)}
      </span>
      <span className="text-[12px] text-[var(--fg-dim)]">
        {leg.league} · {matchup(leg)} · {startTime(leg.startsAt)}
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
  availability,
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
  /** Who may not play, from the injury report. */
  availability: AvailabilityState;
  now: number;
  inSlip: (id: string) => boolean;
  addToSlip: (leg: SlipLeg) => void;
}) {
  const { history, outcome, threshold, pairPayout, opts, waiting, shown, active, byKey, grading, record, leanRecord, moved } = usePickOfDay({
    cheat,
    cheatLoading,
    payouts,
    candidates,
    boardsReady,
    availability,
    now,
  });
  const [showHistory, setShowHistory] = useState(false);
  const flex6 = findEntry(payouts, "flex-6")?.breakEven ?? null;
  const isLean = shown ? kindOf(shown) === "lean" : false;
  const live = shown ? byKey.get(shown.key) ?? null : null;
  const did = live ? didWords(live) : null;
  /** What PrizePicks has up in its place. */
  const changedTo = useMemo(() => (shown && !live ? numberNow(shown, candidates, (c) => c) : null), [shown, live, candidates]);
  // Only the free cheat sheet prices it: its chance counts for about a quarter.
  const sheetOnly = (live ? live.basis : shown?.basis) === "sheet";
  // The books have moved past PrizePicks' number (or their price has moved at it).
  const behind = live && shown && !live.early ? behindOf({ side: shown.side, chance: live.fair, line: shown.line, number: live.number, opened: live.opened }) : null;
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
  const market = useMemo(() => (now ? marketSummary(candidates, opts) : null), [candidates, opts, now]);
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
  // A pick already locked stays locked, so the card has to say when its player turns doubtful.
  const who = shown && !started ? availability.find(shown) : null;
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
      className="rounded-xl bg-[var(--panel)]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--grid)] px-4 py-3">
        <h2 id="potd-title" className="card-title">
          Pick of the Day
        </h2>
        {shown ? <span className="text-[13px] text-[var(--fg-muted)]">{dayLabel(shown.startsAt)}</span> : null}
        {isLean ? (
          <span className="text-[13px] text-[var(--fg-muted)]">
            <Term id="lean">Lean</Term>: no pick clears the bar
          </span>
        ) : null}
        {active ? (
          <span className="inline-flex items-center gap-1 text-[12px] text-[var(--fg-dim)]" title="The first pick (or lean) of each game day is saved so the track record stays honest">
            <Lock size={11} aria-hidden /> Locked {stamp(active.lockedAt)}
          </span>
        ) : shown && waiting && waiting !== "loading" ? (
          <span className="text-[12px] text-[var(--fg-dim)]" title={NOT_LOCKED[waiting].title}>
            Not locked yet: {NOT_LOCKED[waiting].why}
          </span>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 md:ml-auto">
          <StatusPill
            state={lineFreshness(sheetAge)}
            label={sheetAsOf ? `Cheat sheet ${ago(sheetAge)}` : cheatLoading ? "Loading lines" : "No cheat sheet"}
            title={sheetAsOf ? `The free cheat sheet's lines and prices as of ${clock(sheetAsOf)} (5–10 min behind)` : undefined}
          />
          <ExtraBooksPill health={cheat?.books} now={now} />
          <Button size="sm" variant="ghost" className="px-2" disabled={cheatLoading} onClick={onReloadCheat}>
            <RefreshCw size={12} className={cheatLoading ? "animate-spin" : undefined} />
            Check again · free
          </Button>
        </div>
      </div>
      {lastCheck && !cheatLoading ? (
        <div role="status" className="border-b border-[var(--grid)] px-4 py-2 text-[13px] text-[var(--fg-muted)]">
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
          <div className="text-[14px] text-[var(--fg-dim)]">Looking for today&apos;s pick…</div>
        ) : shown ? (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            {/* The pick */}
            <div className="space-y-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="outline">{shown.league}</Badge>
                  <span className="text-[13px] text-[var(--fg-dim)]">
                    {matchup(shown)} · {started ? "started" : startTime(shown.startsAt)}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[22px] font-semibold leading-tight text-[var(--fg)]">
                  {shown.player}
                  {who ? <SitPill who={who} startsAt={shown.startsAt} className="font-normal" /> : null}
                </div>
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
                  <div className="mt-1 text-[13px] text-[var(--fg-dim)]">
                    chance to hit, by {sheetOnly ? "the free cheat sheet" : "the betting market"}
                  </div>
                  {count != null ? (
                    <div
                      className="mt-0.5 text-[13px] text-[var(--fg-muted)]"
                      title={
                        sheetOnly
                          ? "The cheat sheet's chances have run high, so the desk keeps about a quarter of its lean. Picks are chosen and judged by this number."
                          : "The market's chance less the noise in its prices: books that disagree, or a price from hours before the game, count for less. Picks are chosen and judged by it."
                      }
                    >
                      <Term id="counted">Counted</Term> <span className="num text-[var(--fg)]">{pct(count)}</span>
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
                <p className="text-[14px] leading-relaxed text-[var(--fg-muted)]">
                  {active ? "Nothing cleared the bar when this was locked" : "No line clears the bar right now"}, so this is the{" "}
                  <span className="text-[var(--fg)]">lean</span>: the line the desk
                  counts most likely to hit with enough books behind it. At{" "}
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
              <p className="text-[14px] leading-relaxed text-[var(--fg-muted)]">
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

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <div className="mb-1 text-[13px] font-medium text-[var(--fg)]">{isLean ? "Why this line" : "Why this pick"}</div>
                  <ul className="space-y-1 text-[13px] text-[var(--fg-muted)]">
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
                    {did ? (
                      <li>
                        {did}: {live!.recent!.values.join(", ")}, newest first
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
                          ? "The safest line with enough books behind it when it was locked"
                          : "Highest counted chance of any line with enough books behind it"
                        : active
                          ? "The best line that cleared the bar when it was locked"
                          : "Highest counted chance of any line that clears the bar"}
                    </li>
                  </ul>
                </div>
                <div>
                  <div className="mb-1 text-[13px] font-medium text-[var(--fg)]">Watch out</div>
                  <ul className="space-y-1 text-[13px] text-[var(--fg-muted)]">
                    {who && mayNotPlay(who) ? (
                      <li className="text-[var(--fg)]">
                        {sitSentence(who)} {who.injury?.note ?? ""} The desk wouldn&apos;t pick this now.
                      </li>
                    ) : null}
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
                    {!live && !started && shown ? (
                      <li>
                        {changedTo
                          ? `${changedWords(changedTo, shown.lockedAt)}, where this side counts ${pct(changedTo.side === shown.side ? countedOf(changedTo) : 1 - countedOf(changedTo))}.`
                          : "No longer on the board at this number (line moved or pulled)."}
                      </li>
                    ) : null}
                    <li>Even at {pct(judged, 0)}, it misses about {Math.round((1 - judged) * 10)} times in 10.</li>
                  </ul>
                </div>
              </div>

              <div>
                <Fold label={`${surname(shown.player)}'s games, injuries and news`}>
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
                </Fold>
                {isLean || cushion < 0 ? (
                  <Fold label={isLean ? "Why nothing clears the bar" : "The rest of the board"}>
                    <div className="space-y-1.5">
                      {isLean && !active ? <p className="text-[13px] leading-relaxed text-[var(--fg-dim)]">{whyNoPick(outcome, threshold)}</p> : null}
                      <MarketNote m={market} threshold={threshold} />
                    </div>
                  </Fold>
                ) : null}
              </div>
            </div>

            {/* Make it a 2-pick */}
            <div className="space-y-3 self-start rounded-lg bg-[var(--panel-2)] p-4">
              <div>
                <div className="text-[15px] font-semibold text-[var(--fg)]">Make it a 2-pick</div>
                <p className="text-[13px] leading-relaxed text-[var(--fg-dim)]">
                  PrizePicks needs at least 2 picks. Both must hit on a 2-pick Power.
                </p>
              </div>
              {partnerLeg && partnerFair != null && bothHit != null ? (
                <>
                  {suggestion ? (
                    <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">
                      {suggestion.clears
                        ? "Nothing cleared the bar to pair with this when it was locked; this line does now:"
                        : `No second line clears the bar, so this is the closest: the most likely line with enough books behind it in another game, ${((threshold - (partnerCount ?? partnerFair)) * 100).toFixed(1)} points short. It lowers the pair's chance, so only play it if the payout below is met.`}
                    </p>
                  ) : null}
                  <LegLine leg={partnerLeg} counted={partnerCount ?? partnerFair} who={availability.find(partnerLeg)} />
                  <dl className="grid grid-cols-3 gap-2 text-[13px]">
                    <div>
                      <dt className="text-[var(--fg-dim)]" title="The two counted chances multiplied (the market's less price noise): different games don't move together">
                        Both hit
                      </dt>
                      <dd className="num text-[16px] text-[var(--fg)]">{pct(bothHit, 0)}</dd>
                    </div>
                    <div>
                      <dt className="text-[var(--fg-dim)]">At standard {pairPayout}×</dt>
                      <dd className="num text-[16px] text-[var(--fg)]">{signedPct(pairPayout * bothHit - 1)}</dd>
                    </div>
                    <div>
                      <dt className="text-[var(--fg-dim)]">
                        <Term id="payout">Worth it at</Term>
                      </dt>
                      <dd className="num text-[16px] text-[var(--fg)]">{(1 / bothHit).toFixed(2)}× or more</dd>
                    </div>
                  </dl>
                  <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">
                    Different games, so the two picks don&apos;t move together. If the app shows a payout below{" "}
                    <span className="num text-[var(--fg)]">{(1 / bothHit).toFixed(2)}×</span> for this pair, skip it.
                  </p>
                </>
              ) : (
                <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">
                  {isLean
                    ? "No second line from another game has enough books behind it right now."
                    : "No second pick clears the bar right now. A weaker partner lowers your chance of profit, so it's fine to skip today or wait for more lines."}
                </p>
              )}
              {pickSlipId && !started ? (
                <Button size="sm" variant={allInSlip || isLean || cushion < 0 ? "secondary" : "default"} disabled={allInSlip} onClick={addPickToSlip}>
                  {allInSlip ? <Check size={13} /> : <Plus size={13} />}
                  {allInSlip ? "In your slip" : partnerLeg && partnerSlipId ? "Add both to slip" : "Add to slip"}
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="space-y-2 text-[14px] leading-relaxed">
            <div className="card-title">No pick today</div>
            {outcome.considered === 0 ? (
              <p className="text-[var(--fg-muted)]">
                No priced standard lines in the next {PICK_DEFAULTS.horizonHours} hours.
                {sheetErrors > 0 ? " The free cheat sheet didn't load; try again in a minute." : ""}
              </p>
            ) : (
              <p className="text-[var(--fg-muted)]">
                Nothing clears the bar right now. A pick needs at least <span className="num text-[var(--fg)]">{pct(threshold)}</span>,
                {ENOUGH_BOOKS} behind it, prices recent enough for its start time, and a player expected to play. {whyNoPick(outcome, threshold)}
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
      <div className="border-t border-[var(--grid)] px-4 py-2.5 text-[13px]">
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
              {showHistory ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              {history.records.length === 1 ? "The one so far" : `All ${history.records.length}`}
            </button>
          ) : null}
          {history.records.length > 0 ? (
            <span className="inline-flex items-center gap-2 text-[12px] text-[var(--fg-dim)]" role="status">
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
          <span className="ml-auto text-[12px] text-[var(--fg-dim)]">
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
                        className={cn("h-9 w-24 text-[13px]", !gameStarted && "opacity-60")}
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
                        <div className="mt-0.5 max-w-[220px] text-[12px] text-[var(--fg-dim)]">Auto: {r.gradeNote}</div>
                      ) : r.result === "open" && grading.notes[r.id] ? (
                        <div className="mt-0.5 max-w-[220px] text-[12px] text-[var(--fg-dim)]">{grading.notes[r.id]}</div>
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
