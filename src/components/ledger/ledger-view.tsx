"use client";

import { ChevronDown, ChevronRight, Download, RefreshCw, Trash2 } from "lucide-react";
import { Fragment, useCallback, useState } from "react";
import { EquityChart } from "@/components/charts/equity-chart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EdgeBar } from "@/components/ui/edge-bar";
import { Fold } from "@/components/ui/fold";
import { Input } from "@/components/ui/input";
import { PageHead } from "@/components/ui/page-head";
import { ResultBadge } from "@/components/ui/result-badge";
import { Select } from "@/components/ui/select";
import { StatTile } from "@/components/ui/stat-tile";
import { Term } from "@/components/ui/term";
import { UndoBar, type Undoable } from "@/components/ui/undo-bar";
import { newId, useLedger, useSettings, useStatus } from "@/lib/client/desk";
import { useLedgerGraders } from "@/lib/client/ledger-graders";
import { useLimitCheck } from "@/lib/client/limits";
import {
  clv,
  equityCurve,
  expectedProfit,
  pickemOutcome,
  realizedProfit,
  summarize,
  type LedgerBet,
  type LedgerLeg,
} from "@/lib/ledger";
import { americanFromDecimal, money, pct, pts, signedMoney, signedPct, stamp } from "@/lib/format";
import { americanToDecimal } from "@/lib/pricing/odds";
import { entryLabel, findEntry } from "@/lib/pricing/pickem";
import { BOOKS, bookLabel, type PayoutTable } from "@/lib/types";
import { cn } from "@/lib/utils";

const VENUES = [...Object.keys(BOOKS), "prizepicks", "other"];
const BET_RESULTS = ["open", "won", "lost", "push", "void"] as const;
const LEG_RESULTS = ["open", "hit", "miss", "push", "void"] as const;

function venueLabel(v: string) {
  return v === "prizepicks" ? "PrizePicks" : v === "other" ? "Other" : v === "game-lines" ? "Game lines" : bookLabel(v);
}

function percentInput(v: number | null | undefined) {
  return v == null ? "" : String(Math.round(v * 1000) / 10);
}

function parsePercent(s: string): number | null {
  if (s.trim() === "") return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 && n < 100 ? n / 100 : null;
}

/** The fair chance just before the start, typed as a percent. Saved on leaving the box. */
function ClosingInput({ value, label, className, onSave }: { value: number | null | undefined; label: string; className?: string; onSave: (v: number | null) => void }) {
  return (
    <Input
      className={className}
      inputMode="decimal"
      placeholder="—"
      aria-label={label}
      defaultValue={percentInput(value)}
      onBlur={(e) => {
        if (e.target.value !== percentInput(value)) onSave(parsePercent(e.target.value));
      }}
    />
  );
}

function ResultPicker<T extends string>({ value, options, label, className, onPick }: { value: T; options: readonly T[]; label: string; className?: string; onPick: (r: T) => void }) {
  return (
    <Select className={className} aria-label={label} value={value} onChange={(e) => onPick(e.target.value as T)}>
      {options.map((r) => (
        <option key={r} value={r}>
          {r[0]!.toUpperCase() + r.slice(1)}
        </option>
      ))}
    </Select>
  );
}

const withLeg = (b: LedgerBet, i: number, patch: Partial<LedgerLeg>): Partial<LedgerBet> => ({
  legs: (b.legs ?? []).map((l, j) => (j === i ? { ...l, ...patch } : l)),
});

/** One bet as a card, for phones: what it was and how it did, with everything you can change behind "Edit". */
function BetCard({ b, payouts, onChange, onRemove }: { b: LedgerBet; payouts: PayoutTable; onChange: (patch: Partial<LedgerBet>) => void; onRemove: () => void }) {
  const pl = realizedProfit(b, payouts);
  const exp = expectedProfit(b);
  const c = clv(b);
  const entry = b.entryKey ? findEntry(payouts, b.entryKey) : undefined;
  const result = b.kind === "pickem" ? (pickemOutcome(b, payouts)?.result ?? "open") : b.result;
  const price = b.kind === "straight" && b.decimal ? ` at ${americanFromDecimal(b.decimal)}` : "";
  const field = "mt-1 h-10";
  return (
    <li className="px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[15px] font-medium leading-snug text-[var(--fg)]">{entry ? entryLabel(entry) : b.label}</div>
          <div className="num mt-0.5 text-[13px] text-[var(--fg-dim)]">
            {stamp(b.placedAt)} · {venueLabel(b.venue)} · {money(b.stake)}
            {price}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <Badge tone="outline">{result}</Badge>
          {pl != null ? <div className="num mt-1 text-[15px] font-medium text-[var(--fg)]">{signedMoney(pl)}</div> : null}
        </div>
      </div>
      {b.legs?.length ? (
        <ul className="mt-2 space-y-1">
          {b.legs.map((leg, i) => (
            <li key={i} className="flex items-baseline justify-between gap-3 text-[14px] leading-snug text-[var(--fg-muted)]">
              <span className="min-w-0">{leg.label}</span>
              <ResultBadge result={leg.result} actual={leg.actual} className="shrink-0" />
            </li>
          ))}
        </ul>
      ) : null}
      {(exp != null && b.stake > 0) || c ? (
        <div className="mt-2 flex flex-wrap gap-x-4 text-[13px] text-[var(--fg-dim)]">
          {exp != null && b.stake > 0 ? (
            <span>
              <Term id="ev">EV then</Term> <span className="num text-[var(--fg-muted)]">{signedPct(exp / b.stake)}</span>
            </span>
          ) : null}
          {c ? (
            <span>
              <Term id="clv">CLV</Term> <span className="num text-[var(--fg-muted)]">{c.unit === "ev" ? signedPct(c.value) : `${pts(c.value)} pts`}</span>
            </span>
          ) : null}
        </div>
      ) : null}
      <Fold label="Edit" className="mt-1">
        <div className="grid grid-cols-2 gap-3 text-[13px] text-[var(--fg-muted)]">
          <label>
            Stake, $
            <Input className={field} type="number" min={0} inputMode="decimal" value={b.stake} onChange={(e) => onChange({ stake: Number(e.target.value) || 0 })} />
          </label>
          <label>
            Total returned, $
            <Input
              className={field}
              type="number"
              min={0}
              inputMode="decimal"
              placeholder="Worked out"
              defaultValue={b.payoutOverride ?? ""}
              onBlur={(e) => onChange({ payoutOverride: e.target.value === "" ? null : Number(e.target.value) })}
            />
          </label>
          {b.kind === "straight" ? (
            <>
              <label>
                Result
                <ResultPicker className={field} label="Result" value={b.result} options={BET_RESULTS} onPick={(r) => onChange({ result: r })} />
              </label>
              <label>
                Closing fair %
                <ClosingInput className={field} label="Closing fair percent" value={b.closingFair} onSave={(v) => onChange({ closingFair: v })} />
              </label>
            </>
          ) : null}
          {(b.legs ?? []).map((leg, i) => (
            <fieldset key={i} className="col-span-2 grid grid-cols-2 gap-3">
              <legend className="mb-1 text-[14px] text-[var(--fg)]">{leg.label}</legend>
              <label>
                Result
                <ResultPicker className={field} label="Leg result" value={leg.result} options={LEG_RESULTS} onPick={(r) => onChange(withLeg(b, i, { result: r }))} />
              </label>
              {b.kind === "pickem" ? (
                <label>
                  Closing fair %
                  <ClosingInput className={field} label="Leg closing fair percent" value={leg.closingFair} onSave={(v) => onChange(withLeg(b, i, { closingFair: v }))} />
                </label>
              ) : null}
            </fieldset>
          ))}
          <label className="col-span-2">
            Notes
            <Input className={field} defaultValue={b.notes ?? ""} onBlur={(e) => onChange({ notes: e.target.value })} />
          </label>
        </div>
        <Button size="sm" variant="ghost" className="-ml-2 mt-2 h-10 px-2" onClick={onRemove}>
          <Trash2 size={14} /> Delete this bet
        </Button>
      </Fold>
    </li>
  );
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
      <label className="text-[12px] text-[var(--fg-muted)]">
        Venue
        <Select className="mt-1 h-8" value={venue} onChange={(e) => setVenue(e.target.value)}>
          {VENUES.map((v) => (
            <option key={v} value={v}>
              {venueLabel(v)}
            </option>
          ))}
        </Select>
      </label>
      <label className="text-[12px] text-[var(--fg-muted)] md:col-span-2">
        Bet
        <Input className="mt-1 h-8" placeholder="e.g. Celtics ML, or Tatum o27.5 pts" value={label} onChange={(e) => setLabel(e.target.value)} />
      </label>
      <label className="text-[12px] text-[var(--fg-muted)]">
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
      <label className="text-[12px] text-[var(--fg-muted)]">
        Fair % (optional)
        <Input className="mt-1 h-8" placeholder="54.0" value={fair} onChange={(e) => setFair(e.target.value)} />
      </label>
      <label className="text-[12px] text-[var(--fg-muted)]">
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
        <div className="text-[12px] text-[var(--fg-dim)] md:col-span-7">
          {americanFromDecimal(decimal)} · implied {pct(1 / decimal)}
          {fairP ? ` · EV at your fair ${signedPct(fairP * decimal - 1)}` : ""}
          {priceFormat === "cents" ? " · enter the all-in cost per contract, fee included" : ""}
        </div>
      ) : null}
    </div>
  );
}

export function LedgerView() {
  const { bets, add, update, remove, putBack, hydrated } = useLedger();
  const { payouts } = useStatus();
  const { settings } = useSettings();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [change, setChange] = useState<Undoable | null>(null);
  const forget = useCallback(() => setChange(null), []);
  const grader = useLedgerGraders(bets, update, hydrated);
  const s = summarize(bets, payouts);
  const curve = equityCurve(bets, payouts);

  function takeOut(b: LedgerBet) {
    const at = bets.indexOf(b);
    remove(b.id);
    setChange({ text: "Deleted that bet.", undo: () => putBack(b, at) });
  }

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
      <PageHead
        title="Ledger"
        actions={
          <Button size="sm" variant="secondary" disabled={bets.length === 0} onClick={download}>
            <Download size={13} /> Export CSV
          </Button>
        }
      >
        Profit says how the dice landed. Expected profit and beating the close say whether your prices were good, so judge yourself on those, over hundreds of
        bets. Saved on this device and synced to your others.
      </PageHead>

      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-5">
        <StatTile hero className="col-span-2 lg:col-span-1" label="Net profit" value={signedMoney(s.profit)} sub={`${s.settled} settled · ROI ${signedPct(s.roi)}`} />
        <StatTile label={<Term id="expected">Expected profit</Term>} value={signedMoney(s.expected)} sub={`On settled bets · avg EV, all bets ${signedPct(s.meanEv)}`} />
        <StatTile label={<Term id="luck">Luck (variance)</Term>} value={signedMoney(s.luck)} sub="Net less expected. Big swings are normal." />
        <StatTile
          label={<Term id="clv">Beat the close (CLV)</Term>}
          value={s.meanClvEv != null ? signedPct(s.meanClvEv) : s.meanClvPts != null ? `${pts(s.meanClvPts)} pts` : "—"}
          sub={s.beatCloseRate != null ? `Beat the close ${pct(s.beatCloseRate, 0)} of the time` : "Enter closing fair % on bets to track"}
        />
        <StatTile label={<Term id="exposure">Money in play</Term>} value={money(s.openStake)} sub={`${s.open} open · ${pct(s.openStake / settings.bankroll)} of bankroll`} />
      </div>

      {curve.length >= 2 ? (
        <Card>
          <CardHeader className="text-[16px] font-semibold">Running profit: actual vs expected</CardHeader>
          <CardBody>
            <EquityChart points={curve} />
          </CardBody>
        </Card>
      ) : null}

      <Card className="px-4 py-2">
        <Fold label="Log a bet placed elsewhere" open={hydrated && bets.length === 0}>
          <div className="pb-2">
            <ManualBetForm onAdd={add} />
          </div>
        </Fold>
      </Card>

      <Card>
        {grader.waitingGames + grader.waitingProps > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-3 py-2 text-[13px] text-[var(--fg-muted)]">
            <span>
              {[
                grader.waitingGames ? `${grader.waitingGames} game-line bet${grader.waitingGames === 1 ? "" : "s"} (graded from Kalshi's final scores)` : null,
                grader.waitingProps ? `${grader.waitingProps} PrizePicks entr${grader.waitingProps === 1 ? "y" : "ies"} (graded from ESPN box scores)` : null,
              ]
                .filter(Boolean)
                .join(" and ")}{" "}
              waiting on results. They grade themselves once the games are over
              {grader.checkedAt ? ` (checked ${new Date(grader.checkedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })})` : ""}.
            </span>
            <Button size="sm" variant="ghost" className="px-2" disabled={grader.checking} onClick={grader.checkAll}>
              <RefreshCw size={12} className={grader.checking ? "animate-spin" : undefined} /> Check results · free
            </Button>
          </div>
        ) : null}
        {hydrated && bets.length === 0 ? (
          <p className="px-4 py-5 text-[14px] text-[var(--fg-muted)]">
            No bets yet. Log straight bets from the Board, entries from the Slip, or anything else with the form above.
          </p>
        ) : null}
        <ul className="divide-y divide-[var(--grid)] md:hidden">
          {bets.map((b) => (
            <BetCard key={b.id} b={b} payouts={payouts} onChange={(p) => update(b.id, p)} onRemove={() => takeOut(b)} />
          ))}
        </ul>
        <div className={cn("hidden overflow-x-auto", bets.length > 0 && "md:block")}>
          <table className="desk-table">
            <thead>
              <tr>
                <th aria-label="Expand" />
                <th>Placed</th>
                <th>Venue</th>
                <th>Bet</th>
                <th className="r">Stake</th>
                <th className="r">
                  <Term id="odds">Price</Term>
                </th>
                <th className="r">
                  <Term id="fair">Fair then</Term>
                </th>
                <th className="r">
                  <Term id="ev">EV then</Term>
                </th>
                <th className="r">
                  <Term text="The fair chance just before the game started. Fill it in to see whether you beat the close.">Closing fair %</Term>
                </th>
                <th className="r">
                  <Term id="clv">CLV</Term>
                </th>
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
                        {b.kind === "pickem" && entry ? <div className="text-[12px] text-[var(--fg-dim)]">{entryLabel(entry)}</div> : null}
                        {b.gameLegs?.length && b.legs ? (
                          <div className="truncate text-[12px] text-[var(--fg-dim)]" title={b.legs.map((l) => l.label).join(" + ")}>
                            {b.legs.map((l) => l.label).join(" + ")}
                          </div>
                        ) : null}
                      </td>
                      <td className="r">
                        <Input
                          className="ml-auto h-8 w-20 text-right text-[13px]"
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
                          <ClosingInput
                            className="ml-auto h-8 w-16 text-right text-[13px]"
                            label="Closing fair percent"
                            value={b.closingFair}
                            onSave={(v) => update(b.id, { closingFair: v })}
                          />
                        ) : (
                          <span className="text-[12px] text-[var(--fg-dim)]">per leg ▸</span>
                        )}
                      </td>
                      <td className="r">{c ? <EdgeBar value={c.value} scale={c.unit === "ev" ? 0.1 : 0.05} text={c.unit === "ev" ? signedPct(c.value) : `${pts(c.value)} pts`} /> : "—"}</td>
                      <td>
                        {b.kind === "straight" ? (
                          <ResultPicker className="h-9 w-24 text-[14px]" label="Result" value={b.result} options={BET_RESULTS} onPick={(r) => update(b.id, { result: r })} />
                        ) : (
                          <Badge tone="outline">{outcome?.result ?? "open"}</Badge>
                        )}
                      </td>
                      <td className="r num">{pl != null ? signedMoney(pl) : "—"}</td>
                      <td>
                        <Button size="sm" variant="ghost" className="px-2" aria-label="Delete bet" onClick={() => takeOut(b)}>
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
                                          <ClosingInput
                                            className="ml-auto h-8 w-16 text-right text-[13px]"
                                            label="Leg closing fair percent"
                                            value={leg.closingFair}
                                            onSave={(v) => update(b.id, withLeg(b, i, { closingFair: v }))}
                                          />
                                        </td>
                                      ) : null}
                                      <td>
                                        <ResultPicker
                                          className="inline-flex h-9 w-24 text-[14px]"
                                          label="Leg result"
                                          value={leg.result}
                                          options={LEG_RESULTS}
                                          onPick={(r) => update(b.id, withLeg(b, i, { result: r }))}
                                        />
                                        {leg.actual != null ? (
                                          <span className="num ml-2 text-[12px] text-[var(--fg-dim)]" title="The player's number, from the box score">
                                            {leg.actual}
                                          </span>
                                        ) : null}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            ) : null}
                            <div className="flex flex-wrap items-center gap-2 px-2 text-[13px] text-[var(--fg-muted)]">
                              <label htmlFor={`payout-${b.id}`}>Actual total returned (overrides the computed payout)</label>
                              <Input
                                id={`payout-${b.id}`}
                                className="h-9 w-24 text-[14px]"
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
                                className="h-9 w-80 text-[14px]"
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
            </tbody>
          </table>
        </div>
      </Card>
      {change ? <UndoBar change={change} onClose={forget} /> : null}
    </div>
  );
}
