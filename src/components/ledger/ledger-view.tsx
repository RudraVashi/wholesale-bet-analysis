"use client";

import { ChevronDown, ChevronRight, Download, RefreshCw, Trash2 } from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { EquityChart } from "@/components/charts/equity-chart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EdgeBar } from "@/components/ui/edge-bar";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { StatTile } from "@/components/ui/stat-tile";
import { newId, useLedger, useSettings, useStatus } from "@/lib/client/desk";
import { requestGrades } from "@/lib/client/grade";
import { useLimitCheck } from "@/lib/client/limits";
import { readyToGrade, type GradeRequest } from "@/lib/grade";
import type { GameResult } from "@/lib/gamelines";
import {
  applyLegGrades,
  clv,
  equityCurve,
  expectedProfit,
  gradableLegs,
  gradeGameBet,
  legGradeId,
  pickemOutcome,
  realizedProfit,
  summarize,
  type BetResult,
  type LedgerBet,
  type LegResult,
} from "@/lib/ledger";
import { americanFromDecimal, money, pct, pts, signedMoney, signedPct, stamp } from "@/lib/format";
import { americanToDecimal } from "@/lib/pricing/odds";
import { entryLabel, findEntry } from "@/lib/pricing/pickem";
import { BOOKS, bookLabel } from "@/lib/types";

const VENUES = [...Object.keys(BOOKS), "prizepicks", "other"];

function venueLabel(v: string) {
  return v === "prizepicks" ? "PrizePicks" : v === "other" ? "Other" : v === "game-lines" ? "Game lines" : bookLabel(v);
}

/** Games usually settle on Kalshi within an hour of the final whistle; don't ask before then. */
const GRADE_AFTER_MS = 2.5 * 3600_000;

/**
 * Grades open game-line combos from Kalshi's final scores (free). Runs once
 * when the ledger loads and again on demand.
 */
function useGameGrader(bets: LedgerBet[], update: (id: string, patch: Partial<LedgerBet>) => void, hydrated: boolean) {
  const [checking, setChecking] = useState(false);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const latest = useRef(bets);
  useEffect(() => {
    latest.current = bets;
  }, [bets]);
  const waiting = bets.filter((b) => b.result === "open" && b.gameLegs?.length);

  const check = useCallback(async () => {
    const open = latest.current.filter((b) => b.result === "open" && b.gameLegs?.length);
    const now = Date.now();
    const byLeague = new Map<string, Set<string>>();
    for (const b of open)
      for (const [i, g] of (b.gameLegs ?? []).entries()) {
        if (b.legs?.[i]?.result !== "open") continue;
        const t = Date.parse(g.startsAt ?? "");
        if (Number.isFinite(t) && now - t < GRADE_AFTER_MS) continue;
        byLeague.set(g.league, (byLeague.get(g.league) ?? new Set()).add(g.gameId));
      }
    if (byLeague.size === 0) {
      setCheckedAt(now);
      return;
    }
    setChecking(true);
    try {
      const results = new Map<string, GameResult>();
      for (const [league, ids] of byLeague) {
        const qs = new URLSearchParams({ league, ids: [...ids].join(",") });
        const res = await fetch(`/api/games/results?${qs}`, { cache: "no-store" });
        if (!res.ok) continue;
        const body = (await res.json()) as { results?: GameResult[] };
        for (const r of body.results ?? []) results.set(r.id, r);
      }
      for (const b of open) {
        const patch = gradeGameBet(b, results);
        if (patch) update(b.id, patch);
      }
    } catch {
      // Offline or the venue is down: try again later.
    } finally {
      setChecking(false);
      setCheckedAt(Date.now());
    }
  }, [update]);

  const ran = useRef(false);
  useEffect(() => {
    if (!hydrated || ran.current) return;
    ran.current = true;
    void check();
  }, [hydrated, check]);

  return { check, checking, checkedAt, waiting: waiting.length };
}

/**
 * Grades open PrizePicks legs logged from the slip, from ESPN box scores
 * (free). Runs once when the ledger loads and again on demand.
 */
function usePropGrader(bets: LedgerBet[], update: (id: string, patch: Partial<LedgerBet>) => void, hydrated: boolean) {
  const [checking, setChecking] = useState(false);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const latest = useRef(bets);
  useEffect(() => {
    latest.current = bets;
  }, [bets]);
  const waiting = bets.filter((b) => gradableLegs(b).length > 0).length;

  const check = useCallback(async () => {
    const now = Date.now();
    const reqs: GradeRequest[] = [];
    for (const b of latest.current) {
      for (const { index, prop } of gradableLegs(b)) if (readyToGrade(prop, now)) reqs.push({ id: legGradeId(b.id, index), ...prop });
    }
    if (!reqs.length) {
      setCheckedAt(now);
      return;
    }
    setChecking(true);
    try {
      const { outcomes } = await requestGrades(reqs);
      const grades = new Map(outcomes.map((o) => [o.id, { result: o.result, actual: o.actual }]));
      for (const b of latest.current) {
        const patch = applyLegGrades(b, grades);
        if (patch) update(b.id, patch);
      }
    } catch {
      // ESPN unreachable: try again later.
    } finally {
      setChecking(false);
      setCheckedAt(Date.now());
    }
  }, [update]);

  const ran = useRef(false);
  useEffect(() => {
    if (!hydrated || ran.current) return;
    ran.current = true;
    void check();
  }, [hydrated, check]);

  return { check, checking, checkedAt, waiting };
}

function percentInput(v: number | null | undefined) {
  return v == null ? "" : String(Math.round(v * 1000) / 10);
}

function parsePercent(s: string): number | null {
  if (s.trim() === "") return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 && n < 100 ? n / 100 : null;
}

function toCsv(bets: LedgerBet[]): string {
  const head = ["placed_at", "kind", "venue", "label", "stake", "decimal", "fair_at_placement", "closing_fair", "entry", "expected_return", "result", "payout_override", "notes"];
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return [
    head.join(","),
    ...bets.map((b) =>
      [b.placedAt, b.kind, b.venue, b.label, b.stake, b.decimal, b.fairAtPlacement, b.closingFair, b.entryKey, b.expectedReturn, b.result, b.payoutOverride, b.notes]
        .map(esc)
        .join(","),
    ),
  ].join("\n");
}

function ManualBetForm({ onAdd }: { onAdd: (b: LedgerBet) => void }) {
  const okToLog = useLimitCheck();
  const [venue, setVenue] = useState("fanduel");
  const [label, setLabel] = useState("");
  const [priceFormat, setPriceFormat] = useState<"american" | "decimal" | "cents">("american");
  const [price, setPrice] = useState("");
  const [fair, setFair] = useState("");
  const [stake, setStake] = useState("");

  const decimal = (() => {
    const n = Number(price);
    if (!Number.isFinite(n) || price.trim() === "") return null;
    if (priceFormat === "american") return Math.abs(n) >= 100 ? americanToDecimal(n) : null;
    if (priceFormat === "decimal") return n > 1 ? n : null;
    return n > 0 && n < 100 ? 100 / n : null;
  })();
  const fairP = parsePercent(fair);
  const ok = label.trim() && decimal && Number(stake) > 0;

  return (
    <div className="grid gap-2 md:grid-cols-[repeat(6,minmax(0,1fr))_auto] md:items-end">
      <label className="text-[11.5px] text-[var(--fg-muted)]">
        Venue
        <Select className="mt-1 h-8" value={venue} onChange={(e) => setVenue(e.target.value)}>
          {VENUES.map((v) => (
            <option key={v} value={v}>
              {venueLabel(v)}
            </option>
          ))}
        </Select>
      </label>
      <label className="text-[11.5px] text-[var(--fg-muted)] md:col-span-2">
        Bet
        <Input className="mt-1 h-8" placeholder="e.g. Celtics ML, or Tatum o27.5 pts" value={label} onChange={(e) => setLabel(e.target.value)} />
      </label>
      <label className="text-[11.5px] text-[var(--fg-muted)]">
        Price
        <div className="mt-1 flex gap-1">
          <Select className="h-8 w-[74px] px-1.5" value={priceFormat} onChange={(e) => setPriceFormat(e.target.value as typeof priceFormat)} aria-label="Price format">
            <option value="american">US</option>
            <option value="decimal">Dec</option>
            <option value="cents">¢</option>
          </Select>
          <Input className="h-8" placeholder={priceFormat === "american" ? "-110" : priceFormat === "decimal" ? "1.91" : "52"} value={price} onChange={(e) => setPrice(e.target.value)} />
        </div>
      </label>
      <label className="text-[11.5px] text-[var(--fg-muted)]">
        Fair % (optional)
        <Input className="mt-1 h-8" placeholder="54.0" value={fair} onChange={(e) => setFair(e.target.value)} />
      </label>
      <label className="text-[11.5px] text-[var(--fg-muted)]">
        Stake
        <Input className="mt-1 h-8" type="number" min={0} value={stake} onChange={(e) => setStake(e.target.value)} />
      </label>
      <Button
        size="sm"
        disabled={!ok}
        onClick={() => {
          if (!okToLog()) return;
          onAdd({
            id: newId("bet"),
            placedAt: new Date().toISOString(),
            kind: "straight",
            venue,
            label: label.trim(),
            stake: Number(stake),
            decimal: decimal!,
            fairAtPlacement: fairP ?? undefined,
            closingFair: null,
            result: "open",
          });
          setLabel("");
          setPrice("");
          setFair("");
          setStake("");
        }}
      >
        Add bet
      </Button>
      {decimal ? (
        <div className="text-[11.5px] text-[var(--fg-dim)] md:col-span-7">
          {americanFromDecimal(decimal)} · implied {pct(1 / decimal)}
          {fairP ? ` · EV at your fair ${signedPct(fairP * decimal - 1)}` : ""}
          {priceFormat === "cents" ? " · enter the all-in cost per contract, fee included" : ""}
        </div>
      ) : null}
    </div>
  );
}

export function LedgerView() {
  const { bets, add, update, remove, hydrated } = useLedger();
  const { payouts } = useStatus();
  const { settings } = useSettings();
  const [expanded, setExpanded] = useState<string | null>(null);
  const grader = useGameGrader(bets, update, hydrated);
  const propGrader = usePropGrader(bets, update, hydrated);
  const checkAll = () => {
    void grader.check();
    void propGrader.check();
  };
  const lastChecked = Math.max(grader.checkedAt ?? 0, propGrader.checkedAt ?? 0);
  const s = summarize(bets, payouts);
  const curve = equityCurve(bets, payouts);

  function download() {
    const blob = new Blob([toCsv(bets)], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `edge-desk-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-semibold">Ledger</h1>
          <p className="max-w-3xl text-[12.5px] text-[var(--fg-muted)]">
            Profit tells you how the dice landed. Expected profit and closing-line value tell you whether your prices were good — judge yourself on
            those over hundreds of bets, not on last night. Saved on this device and synced to your others (PC and phone).
          </p>
        </div>
        <Button size="sm" variant="secondary" disabled={bets.length === 0} onClick={download}>
          <Download size={13} /> Export CSV
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatTile hero label="Net profit" value={signedMoney(s.profit)} sub={`${s.settled} settled · ROI ${signedPct(s.roi)}`} />
        <StatTile label="Expected profit" value={signedMoney(s.expected)} sub={`On settled bets · avg EV, all bets ${signedPct(s.meanEv)}`} />
        <StatTile label="Variance (actual − expected)" value={signedMoney(s.luck)} sub="Luck, not skill. Expect big swings." />
        <StatTile
          label="Closing-line value"
          value={s.meanClvEv != null ? signedPct(s.meanClvEv) : s.meanClvPts != null ? `${pts(s.meanClvPts)} pts` : "—"}
          sub={s.beatCloseRate != null ? `Beat the close ${pct(s.beatCloseRate, 0)} of the time` : "Enter closing fair % on bets to track"}
        />
        <StatTile label="Open exposure" value={money(s.openStake)} sub={`${s.open} open · ${pct(s.openStake / settings.bankroll)} of bankroll`} />
      </div>

      {curve.length >= 2 ? (
        <Card>
          <CardHeader className="text-[13px] font-medium">Running profit: actual vs expected</CardHeader>
          <CardBody>
            <EquityChart points={curve} />
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="text-[13px] font-medium">Log a bet placed elsewhere</CardHeader>
        <CardBody>
          <ManualBetForm onAdd={add} />
        </CardBody>
      </Card>

      <Card>
        {grader.waiting + propGrader.waiting > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-3 py-2 text-[12px] text-[var(--fg-muted)]">
            <span>
              {[
                grader.waiting ? `${grader.waiting} game-line bet${grader.waiting === 1 ? "" : "s"} (graded from Kalshi's final scores)` : null,
                propGrader.waiting ? `${propGrader.waiting} PrizePicks entr${propGrader.waiting === 1 ? "y" : "ies"} (graded from ESPN box scores)` : null,
              ]
                .filter(Boolean)
                .join(" and ")}{" "}
              waiting on results. They grade themselves once the games are over
              {lastChecked ? ` (checked ${new Date(lastChecked).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })})` : ""}.
            </span>
            <Button size="sm" variant="ghost" className="h-6 px-2 text-[11.5px]" disabled={grader.checking || propGrader.checking} onClick={checkAll}>
              <RefreshCw size={12} className={grader.checking || propGrader.checking ? "animate-spin" : undefined} /> Check results · free
            </Button>
          </div>
        ) : null}
        <div className="overflow-x-auto">
          <table className="desk-table">
            <thead>
              <tr>
                <th aria-label="Expand" />
                <th>Placed</th>
                <th>Venue</th>
                <th>Bet</th>
                <th className="r">Stake</th>
                <th className="r">Price</th>
                <th className="r">Fair then</th>
                <th className="r">EV then</th>
                <th className="r">Closing fair %</th>
                <th className="r">CLV</th>
                <th>Result</th>
                <th className="r">P/L</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {bets.map((b) => {
                const pl = realizedProfit(b, payouts);
                const exp = expectedProfit(b);
                const c = clv(b);
                const open = expanded === b.id;
                const outcome = b.kind === "pickem" ? pickemOutcome(b, payouts) : null;
                const entry = b.entryKey ? findEntry(payouts, b.entryKey) : undefined;
                return (
                  <Fragment key={b.id}>
                    <tr>
                      <td className="w-6">
                        <button
                          className="text-[var(--fg-dim)]"
                          aria-label={open ? "Collapse" : "Expand"}
                          aria-expanded={open}
                          onClick={() => setExpanded(open ? null : b.id)}
                        >
                          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </button>
                      </td>
                      <td className="num whitespace-nowrap text-[var(--fg-muted)]">{stamp(b.placedAt)}</td>
                      <td className="whitespace-nowrap">{venueLabel(b.venue)}</td>
                      <td className="max-w-[340px]">
                        <div className="truncate" title={b.label}>
                          {b.label}
                        </div>
                        {b.kind === "pickem" && entry ? <div className="text-[11px] text-[var(--fg-dim)]">{entryLabel(entry)}</div> : null}
                        {b.gameLegs?.length && b.legs ? (
                          <div className="truncate text-[11px] text-[var(--fg-dim)]" title={b.legs.map((l) => l.label).join(" + ")}>
                            {b.legs.map((l) => l.label).join(" + ")}
                          </div>
                        ) : null}
                      </td>
                      <td className="r">
                        <Input
                          className="ml-auto h-7 w-20 text-right text-[12px]"
                          type="number"
                          min={0}
                          aria-label="Stake"
                          value={b.stake}
                          onChange={(e) => update(b.id, { stake: Number(e.target.value) || 0 })}
                        />
                      </td>
                      <td className="r num">{b.kind === "straight" ? americanFromDecimal(b.decimal) : b.expectedReturn ? `${b.expectedReturn.toFixed(2)}×` : "—"}</td>
                      <td className="r num">{b.kind === "straight" ? pct(b.fairAtPlacement) : "—"}</td>
                      <td className="r num">{exp != null && b.stake > 0 ? signedPct(exp / b.stake) : "—"}</td>
                      <td className="r">
                        {b.kind === "straight" ? (
                          <Input
                            className="ml-auto h-7 w-16 text-right text-[12px]"
                            placeholder="—"
                            aria-label="Closing fair percent"
                            defaultValue={percentInput(b.closingFair)}
                            onBlur={(e) => update(b.id, { closingFair: parsePercent(e.target.value) })}
                          />
                        ) : (
                          <span className="text-[11px] text-[var(--fg-dim)]">per leg ▸</span>
                        )}
                      </td>
                      <td className="r">{c ? <EdgeBar value={c.value} scale={c.unit === "ev" ? 0.1 : 0.05} text={c.unit === "ev" ? signedPct(c.value) : `${pts(c.value)} pts`} /> : "—"}</td>
                      <td>
                        {b.kind === "straight" ? (
                          <Select className="h-7 w-24 text-[12px]" aria-label="Result" value={b.result} onChange={(e) => update(b.id, { result: e.target.value as BetResult })}>
                            {(["open", "won", "lost", "push", "void"] as const).map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </Select>
                        ) : (
                          <Badge tone="outline">{outcome?.result ?? "open"}</Badge>
                        )}
                      </td>
                      <td className="r num">{pl != null ? signedMoney(pl) : "—"}</td>
                      <td>
                        <Button size="sm" variant="ghost" className="h-6 px-2" aria-label="Delete bet" onClick={() => remove(b.id)}>
                          <Trash2 size={13} />
                        </Button>
                      </td>
                    </tr>
                    {open ? (
                      <tr>
                        <td colSpan={13} className="bg-[var(--panel-2)]">
                          <div className="space-y-2 py-1">
                            {b.kind === "pickem" || (b.legs?.length ?? 0) > 0 ? (
                              <table className="desk-table">
                                <thead>
                                  <tr>
                                    <th>Leg</th>
                                    <th className="r">Fair then</th>
                                    {b.kind === "pickem" ? <th className="r">Closing fair %</th> : null}
                                    <th>Result</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(b.legs ?? []).map((leg, i) => (
                                    <tr key={i}>
                                      <td>{leg.label}</td>
                                      <td className="r num">{pct(leg.fair)}</td>
                                      {b.kind === "pickem" ? (
                                        <td className="r">
                                          <Input
                                            className="ml-auto h-7 w-16 text-right text-[12px]"
                                            placeholder="—"
                                            aria-label="Leg closing fair percent"
                                            defaultValue={percentInput(leg.closingFair)}
                                            onBlur={(e) => {
                                              const legs = [...(b.legs ?? [])];
                                              legs[i] = { ...leg, closingFair: parsePercent(e.target.value) };
                                              update(b.id, { legs });
                                            }}
                                          />
                                        </td>
                                      ) : null}
                                      <td>
                                        <Select
                                          className="h-7 w-24 text-[12px]"
                                          aria-label="Leg result"
                                          value={leg.result}
                                          onChange={(e) => {
                                            const legs = [...(b.legs ?? [])];
                                            legs[i] = { ...leg, result: e.target.value as LegResult };
                                            update(b.id, { legs });
                                          }}
                                        >
                                          {(["open", "hit", "miss", "push", "void"] as const).map((r) => (
                                            <option key={r} value={r}>
                                              {r}
                                            </option>
                                          ))}
                                        </Select>
                                        {leg.actual != null ? (
                                          <span className="num ml-2 text-[11.5px] text-[var(--fg-dim)]" title="The player's number, from the box score">
                                            {leg.actual}
                                          </span>
                                        ) : null}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            ) : null}
                            <div className="flex flex-wrap items-center gap-2 px-2 text-[12px] text-[var(--fg-muted)]">
                              <label htmlFor={`payout-${b.id}`}>Actual total returned (overrides the computed payout)</label>
                              <Input
                                id={`payout-${b.id}`}
                                className="h-7 w-24 text-[12px]"
                                type="number"
                                min={0}
                                placeholder="—"
                                defaultValue={b.payoutOverride ?? ""}
                                onBlur={(e) => update(b.id, { payoutOverride: e.target.value === "" ? null : Number(e.target.value) })}
                              />
                              <label htmlFor={`notes-${b.id}`} className="ml-4">
                                Notes
                              </label>
                              <Input
                                id={`notes-${b.id}`}
                                className="h-7 w-80 text-[12px]"
                                defaultValue={b.notes ?? ""}
                                onBlur={(e) => update(b.id, { notes: e.target.value })}
                              />
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
              {hydrated && bets.length === 0 ? (
                <tr>
                  <td colSpan={13} className="p-6 text-[var(--fg-dim)]">
                    No bets yet. Log straight bets from the board, entries from the slip, or anything else with the form above.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
