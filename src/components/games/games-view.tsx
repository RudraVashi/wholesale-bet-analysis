"use client";

import Link from "next/link";
import { BookmarkPlus, Check, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { FloatingBar } from "@/components/ui/floating-bar";
import { EdgeBar } from "@/components/ui/edge-bar";
import { Input } from "@/components/ui/input";
import { StatusPill } from "@/components/ui/status";
import { comboKey, MAX_COMBO_LEGS, newId, useCombo, useGames, useLedger, useSettings, type ComboLeg } from "@/lib/client/desk";
import { useNow } from "@/lib/client/use-now";
import { ago, ageSeconds, dayKey, dayLabel, lineFreshness, money, pct, signedPct, startTime, timeOfDay } from "@/lib/format";
import {
  comboMath,
  GAME_LEAGUES,
  gameFair,
  gameLeague,
  legChance,
  legEv,
  legLabel,
  mainLine,
  parseLine,
  parsePayout,
  sideFair,
  signedLine,
  VENUE_LABEL,
  weakestLeg,
  type GameBoardPayload,
  type GameFair,
  type GameLeague,
  type GameLine,
  type GameMarket,
  type LegPick,
  type TeamSide,
} from "@/lib/gamelines";
import type { LedgerBet } from "@/lib/ledger";
import { cn } from "@/lib/utils";

/** Venues further apart than this get a "check" flag. */
const GAP_FLAG = 0.03;
/** Price moves smaller than this (in probability) aren't worth showing. */
const MOVE_SHOWN = 0.005;

function mult(x: number | null | undefined): string {
  if (x == null || !Number.isFinite(x)) return "—";
  return `${x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)}×`;
}

function oneIn(p: number): string {
  if (p <= 0) return "never";
  const n = 1 / p;
  return n < 1.5 ? "most of the time" : `about 1 in ${n < 10 ? n.toFixed(1) : Math.round(n)}`;
}

/** Market chance and push chance for any leg, from the game as last loaded. */
function chanceOf(g: GameLine | undefined, fair: GameFair | null | undefined, leg: Pick<ComboLeg, "market" | "pick" | "line">) {
  if (!g) return null;
  if (leg.market === "moneyline") return fair && (leg.pick === "away" || leg.pick === "home") ? { win: sideFair(fair, leg.pick), push: 0 } : null;
  return leg.line == null ? null : legChance(g, leg.market, leg.pick, leg.line);
}

function TeamButton({ name, fair, selected, onClick }: { name: string; fair: number | null; selected: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={fair == null}
      onClick={onClick}
      aria-pressed={selected}
      title={fair == null ? "No usable price" : selected ? "In your combo: tap to remove" : "Add to the combo checker"}
      className={cn(
        "flex w-full min-w-0 items-center md:min-w-[128px] justify-between gap-2 rounded-md border px-2 py-1.5 text-left transition-colors disabled:opacity-40",
        selected ? "border-[var(--accent)] bg-[var(--accent)]/15" : "border-[var(--border)] hover:border-[var(--fg-dim)] hover:bg-[var(--panel-2)]",
      )}
    >
      <span className="min-w-0">
        <span className="block truncate text-[13px] text-[var(--fg)]">{name}</span>
        <span className="num block text-[11px] text-[var(--fg-dim)]">fair {fair != null ? mult(1 / fair) : "—"}</span>
      </span>
      <span className="flex items-center gap-1">
        <span className="num text-[14px] font-semibold text-[var(--fg)]">{pct(fair, 0)}</span>
        {selected ? <Check size={12} className="text-[var(--accent)]" aria-hidden /> : <Plus size={12} className="text-[var(--fg-dim)]" aria-hidden />}
      </span>
    </button>
  );
}

/** A compact spread or total pick: "MEM −8.5   49%". */
function LineButton({ label, chance, selected, onClick, title }: { label: string; chance: number | null; selected: boolean; onClick: () => void; title: string }) {
  return (
    <button
      type="button"
      disabled={chance == null}
      onClick={onClick}
      aria-pressed={selected}
      title={chance == null ? "Not priced" : selected ? "In your combo: tap to remove" : title}
      className={cn(
        "flex w-full min-w-0 items-center md:min-w-[112px] justify-between gap-2 rounded border px-2 py-2 text-left md:py-[3px] text-[12px] transition-colors disabled:opacity-40",
        selected ? "border-[var(--accent)] bg-[var(--accent)]/15" : "border-[var(--border)] hover:border-[var(--fg-dim)] hover:bg-[var(--panel-2)]",
      )}
    >
      <span className="num whitespace-nowrap text-[var(--fg-muted)]">{label}</span>
      <span className="num font-medium text-[var(--fg)]">{pct(chance, 0)}</span>
    </button>
  );
}

function Sources({ g, fair }: { g: GameLine; fair: GameFair | null }) {
  if (!fair) return <span className="text-[11.5px] text-[var(--fg-dim)]">No usable price</span>;
  return (
    <div className="space-y-0.5 text-[11.5px] text-[var(--fg-muted)]">
      {g.quotes.map((q) => (
        <div key={q.venue} className="num whitespace-nowrap">
          {VENUE_LABEL[q.venue]} {pct(q.away, 1)} / {pct(1 - q.away, 1)}
          <span className="text-[var(--fg-dim)]"> · ±{((q.spread / 2) * 100).toFixed(1)}</span>
        </div>
      ))}
      {fair.gap != null && fair.gap > GAP_FLAG ? (
        <StatusPill state="warn" label={`${(fair.gap * 100).toFixed(1)} pts apart`} title="The two venues disagree; the price is less certain" />
      ) : null}
    </div>
  );
}

interface PickTarget {
  g: GameLine;
  market: GameMarket;
  pick: LegPick;
  line: number | null;
}

function GamesTable({
  games,
  fairs,
  now,
  selected,
  onPick,
}: {
  games: GameLine[];
  fairs: Map<string, GameFair | null>;
  now: number;
  selected: (gameId: string, market: GameMarket, pick: LegPick) => boolean;
  onPick: (t: PickTarget) => void;
}) {
  const days: { key: string; label: string; games: GameLine[] }[] = [];
  for (const g of games) {
    const key = dayKey(g.startsAt) ?? g.date;
    const last = days[days.length - 1];
    if (last?.key === key) last.games.push(g);
    else days.push({ key, label: dayLabel(g.startsAt), games: [g] });
  }
  const anyLadders = games.some((g) => g.spread || g.total);
  const cols = anyLadders ? 6 : 4;

  /** Everything one game shows, for the phone cards and the desktop table alike. */
  const parts = (g: GameLine) => {
    const fair = fairs.get(g.id) ?? null;
    const started = now > 0 && Date.parse(g.startsAt ?? "") <= now;
    const sl = mainLine(g, "spread");
    const tl = mainLine(g, "total");
    // The favorite's line and the underdog's mirror image.
    const favPick = sl?.pick as TeamSide | undefined;
    const dogPick: TeamSide | undefined = favPick === "home" ? "away" : favPick === "away" ? "home" : undefined;
    const code = (p: TeamSide) => (p === "home" ? g.home.code : g.away.code);
    const start = started ? (
      <Badge tone="accent" title="Under way: prices are live, in-game odds">
        Live
      </Badge>
    ) : (
      <span title={g.startExact ? undefined : "Estimated from Kalshi's settle time"}>
        {g.startExact ? "" : "≈ "}
        {timeOfDay(g.startsAt)}
      </span>
    );
    const team = (side: TeamSide) => (
      <TeamButton
        name={side === "away" ? g.away.name : g.home.name}
        fair={fair?.[side] ?? null}
        selected={selected(g.id, "moneyline", side)}
        onClick={() => onPick({ g, market: "moneyline", pick: side, line: null })}
      />
    );
    const spread =
      sl && favPick && dogPick
        ? [
            { p: favPick, line: sl.line },
            { p: dogPick, line: -sl.line },
          ].map(({ p, line }) => (
            <LineButton
              key={p}
              label={`${code(p)} ${signedLine(line)}`}
              chance={legChance(g, "spread", p, line)?.win ?? null}
              selected={selected(g.id, "spread", p)}
              onClick={() => onPick({ g, market: "spread", pick: p, line })}
              title="Add this spread to the combo checker; change the line there to match your app"
            />
          ))
        : null;
    const total = tl
      ? (["over", "under"] as const).map((p) => (
          <LineButton
            key={p}
            label={`${p === "over" ? "O" : "U"} ${tl.line}`}
            chance={legChance(g, "total", p, tl.line)?.win ?? null}
            selected={selected(g.id, "total", p)}
            onClick={() => onPick({ g, market: "total", pick: p, line: tl.line })}
            title="Add this total to the combo checker; change the line there to match your app"
          />
        ))
      : null;
    return { fair, start, team, spread, total };
  };

  return (
    <>
      {/* Phone: one card per game */}
      <div className="md:hidden">
        {days.map((d) => (
          <div key={d.key}>
            <div className="border-b border-[var(--grid)] bg-[var(--panel-2)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--fg-muted)]">{d.label}</div>
            {d.games.map((g) => {
              const { fair, start, team, spread, total } = parts(g);
              return (
                <div key={g.id} className="space-y-2 border-b border-[var(--grid)] px-3 py-3">
                  <div className="flex items-start justify-between gap-2 text-[12px] text-[var(--fg-muted)]">
                    <span>{start}</span>
                    <Sources g={g} fair={fair} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {team("away")}
                    {team("home")}
                  </div>
                  {spread ? (
                    <div className="grid grid-cols-[44px_1fr_1fr] items-center gap-2">
                      <span className="text-[11px] text-[var(--fg-dim)]">Spread</span>
                      {spread}
                    </div>
                  ) : null}
                  {total ? (
                    <div className="grid grid-cols-[44px_1fr_1fr] items-center gap-2">
                      <span className="text-[11px] text-[var(--fg-dim)]">Total</span>
                      {total}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="hidden overflow-x-auto md:block">
        <table className="desk-table">
          <thead>
            <tr>
              <th>Start</th>
              <th>Away</th>
              <th>Home</th>
              {anyLadders ? (
                <>
                  <th title="The line a sportsbook would likely hang, priced from Kalshi's spread ladder">Spread</th>
                  <th title="The middle total, priced from Kalshi's total ladder">Total</th>
                </>
              ) : null}
              <th>To win (away / home)</th>
            </tr>
          </thead>
          {days.map((d) => (
            <tbody key={d.key}>
              <tr>
                <td colSpan={cols} className="bg-[var(--panel-2)] py-1 text-[11.5px] font-medium text-[var(--fg-muted)]">
                  {d.label}
                </td>
              </tr>
              {d.games.map((g) => {
                const { fair, start, team, spread, total } = parts(g);
                return (
                  <tr key={g.id}>
                    <td className="whitespace-nowrap text-[var(--fg-muted)]">{start}</td>
                    <td>{team("away")}</td>
                    <td>{team("home")}</td>
                    {anyLadders ? (
                      <>
                        <td>{spread ? <div className="space-y-1">{spread}</div> : <span className="text-[11.5px] text-[var(--fg-dim)]">—</span>}</td>
                        <td>{total ? <div className="space-y-1">{total}</div> : <span className="text-[11.5px] text-[var(--fg-dim)]">—</span>}</td>
                      </>
                    ) : null}
                    <td>
                      <Sources g={g} fair={fair} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
    </>
  );
}

/** A line box that keeps what's being typed and only commits readable numbers. */
function LineInput({ value, signed, onCommit, label }: { value: number | null; signed: boolean; onCommit: (n: number) => void; label: string }) {
  const shown = value == null ? "" : signed ? signedLine(value) : String(value);
  const [draft, setDraft] = useState<string | null>(null);
  const bad = draft != null && draft.trim() !== "" && parseLine(draft) == null;
  return (
    <Input
      className={cn("h-7 text-[12.5px]", bad && "border-[var(--critical)]")}
      value={draft ?? shown}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = parseLine(e.target.value);
        if (n != null) onCommit(n);
      }}
      onBlur={() => setDraft(null)}
      aria-label={label}
    />
  );
}

function ComboChecker({
  chance,
  now,
}: {
  /** Current market chance (and push chance) for a leg, when its league has loaded. */
  chance: (leg: Pick<ComboLeg, "gameId" | "market" | "pick" | "line">) => { win: number; push: number } | null;
  now: number;
}) {
  const { combo, setLegPayout, setLegLine, remove, setComboPayout, setStake, clear } = useCombo();
  const ledger = useLedger();
  const [saved, setSaved] = useState<string | null>(null);

  const legs = combo.legs.map((l) => {
    const live = chance(l);
    const fair = live?.win ?? l.fairAtAdd;
    const payout = parsePayout(l.payout);
    return { leg: l, key: comboKey(l), fair, push: live?.push ?? 0, live: live != null, payout, ev: payout != null ? legEv(fair, payout) : null };
  });
  const comboPayout = parsePayout(combo.comboPayout);
  const m = comboMath(
    legs.map((l) => ({ fair: l.fair, payout: l.payout })),
    comboPayout,
  );
  const weak = weakestLeg(
    legs.map((l) => ({ fair: l.fair, payout: l.payout })),
    m.comboBoost,
  );
  const stake = Number(combo.stake);
  const stakeOk = Number.isFinite(stake) && stake > 0;
  const winAmount = stakeOk && m.payout != null ? stake * m.payout : null;
  const games = new Map<string, number>();
  for (const l of legs) games.set(l.leg.gameId, (games.get(l.leg.gameId) ?? 0) + 1);
  const sameGame = [...games.values()].some((n) => n > 1);
  const pushes = legs.some((l) => l.push > 0.001);

  function save() {
    if (!stakeOk || m.payout == null || legs.length === 0) return;
    const bet: LedgerBet = {
      id: newId("bet"),
      placedAt: new Date().toISOString(),
      kind: "straight",
      venue: "game-lines",
      label: legs.length === 1 ? legLabel(legs[0]!.leg) : `${legs.length}-leg combo`,
      stake,
      decimal: m.payout,
      fairAtPlacement: m.hitAll,
      closingFair: null,
      legs: legs.map((l) => ({ label: legLabel(l.leg), fair: l.fair, result: "open" })),
      gameLegs: legs.map((l) => ({
        gameId: l.leg.gameId,
        league: l.leg.league,
        market: l.leg.market,
        pick: l.leg.pick,
        line: l.leg.line,
        startsAt: l.leg.startsAt,
      })),
      result: "open",
    };
    ledger.add(bet);
    setSaved(bet.id);
  }

  return (
    <Card>
      <CardHeader className="flex items-center justify-between gap-2">
        <div>
          <div className="text-[14px] font-semibold">Combo checker</div>
          <div className="text-[11.5px] text-[var(--fg-dim)]">
            {legs.length === 0 ? "Tap teams, spreads or totals to add them" : `${legs.length} leg${legs.length === 1 ? "" : "s"} · max ${MAX_COMBO_LEGS}`}
          </div>
        </div>
        {legs.length > 0 ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              clear();
              setSaved(null);
            }}
          >
            <Trash2 size={13} /> Clear
          </Button>
        ) : null}
      </CardHeader>
      <CardBody className="space-y-4">
        {legs.length === 0 ? (
          <div className="space-y-2 text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
            <p>Build the same picks you have in FanDuel Predicts, Kalshi or a sportsbook parlay:</p>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Tap each pick: a team to win, a spread, or a total.</li>
              <li>If your app&apos;s line is different (say −9 instead of −8.5), type it in. The chance updates.</li>
              <li>
                Type what your app pays for each one: <span className="num text-[var(--fg)]">1.96x</span>, <span className="num text-[var(--fg)]">+150</span> or{" "}
                <span className="num text-[var(--fg)]">51¢</span>, and the combo payout too, if it shows one.
              </li>
            </ol>
            <p>You&apos;ll see the real chance it all hits and whether the payout is worth it.</p>
          </div>
        ) : (
          <>
            <ul className="space-y-3">
              {legs.map(({ leg, key, fair, push, live, payout, ev }) => {
                const started = now > 0 && Date.parse(leg.startsAt ?? "") <= now;
                const bad = leg.payout.trim() !== "" && payout == null;
                const moved = live ? fair - leg.fairAtAdd : 0;
                return (
                  <li key={key} className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-[13px] text-[var(--fg)]">
                          {leg.market === "moneyline" ? (
                            <>
                              {leg.team} <span className="text-[var(--fg-dim)]">to win</span>
                            </>
                          ) : leg.market === "spread" ? (
                            <>
                              {leg.team} <span className="text-[var(--fg-dim)]">spread</span>
                            </>
                          ) : (
                            <>
                              {leg.team} <span className="text-[var(--fg-dim)]">total {leg.league === "NHL" ? "goals" : "points"}</span>
                            </>
                          )}
                        </div>
                        <div className="truncate text-[11px] text-[var(--fg-dim)]">
                          {leg.league} · {leg.market === "total" ? `${leg.away} @ ${leg.home}` : `vs ${leg.opponent}`} · {started ? "started" : startTime(leg.startsAt)}
                        </div>
                      </div>
                      <button className="text-[var(--fg-dim)] hover:text-[var(--fg)]" onClick={() => remove(key)} aria-label={`Remove ${legLabel(leg)}`}>
                        <X size={14} />
                      </button>
                    </div>
                    <div className={cn("mt-2 grid items-end gap-2", leg.market === "moneyline" ? "grid-cols-[1fr_1fr_1.1fr]" : "grid-cols-[0.8fr_1fr_0.9fr_1.1fr]")}>
                      {leg.market !== "moneyline" ? (
                        <label className="block">
                          <span className="text-[10.5px] text-[var(--fg-dim)]">Line</span>
                          <LineInput
                            value={leg.line}
                            signed={leg.market === "spread"}
                            label={`Line for ${legLabel(leg)}`}
                            onCommit={(n) => setLegLine(key, n, chance({ ...leg, line: n })?.win ?? null)}
                          />
                        </label>
                      ) : null}
                      <div>
                        <div className="text-[10.5px] text-[var(--fg-dim)]">Market chance</div>
                        <div
                          className="num text-[14px] text-[var(--fg)]"
                          title={live ? (leg.market === "moneyline" ? "Kalshi and Polymarket, vig removed" : "Kalshi's ladder, read at this line") : "As of when you added it (this league isn't loaded, or the line is past what Kalshi prices)"}
                        >
                          {pct(fair, 1)}
                          {live ? "" : "*"}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10.5px] text-[var(--fg-dim)]">Fair payout</div>
                        <div className="num text-[14px] text-[var(--fg)]">{mult(1 / fair)}</div>
                      </div>
                      <label className="block">
                        <span className="text-[10.5px] text-[var(--fg-dim)]">Your app pays</span>
                        <Input
                          className={cn("h-7 text-[12.5px]", bad && "border-[var(--critical)]")}
                          placeholder="1.96x"
                          value={leg.payout}
                          onChange={(e) => setLegPayout(key, e.target.value)}
                          aria-label={`What your app pays for ${legLabel(leg)}`}
                        />
                      </label>
                    </div>
                    {Math.abs(moved) >= MOVE_SHOWN || push > 0.001 ? (
                      <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-[var(--fg-dim)]">
                        {Math.abs(moved) >= MOVE_SHOWN ? (
                          <span title="Change in the market chance since you added this pick (or last changed its line)">
                            <span className={moved > 0 ? "text-[var(--good-text)]" : "text-[var(--fg-muted)]"}>
                              {moved > 0 ? "▲" : "▼"} {(Math.abs(moved) * 100).toFixed(1)} pts
                            </span>{" "}
                            since added ({pct(leg.fairAtAdd, 1)})
                          </span>
                        ) : null}
                        {push > 0.001 ? <span>Lands exactly on {Math.abs(leg.line ?? 0)} {pct(push, 0)} of the time (a push)</span> : null}
                      </div>
                    ) : null}
                    {bad ? (
                      <div className="mt-1 text-[11px] text-[var(--fg-muted)]">Can&apos;t read that. Try 1.96x, +150 or 51¢.</div>
                    ) : ev != null && payout != null ? (
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11.5px] text-[var(--fg-muted)]">
                        <span>
                          App&apos;s price <span className="num">{pct(1 / payout, 1)}</span> vs market <span className="num">{pct(fair, 1)}</span>
                        </span>
                        <EdgeBar value={ev} scale={0.05} text={signedPct(ev)} />
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>

            {sameGame ? (
              <p className="rounded-md border border-[var(--warn)]/50 p-2 text-[12px] leading-relaxed text-[var(--fg-muted)]">
                <StatusPill state="warn" label="Same game" /> Some legs are from the same game, so they hit or miss together (a team that covers
                usually won). The chance below treats them as separate, so it&apos;s off: too low when they agree, too high when they pull apart.
              </p>
            ) : null}

            <div className="space-y-3 border-t border-[var(--border)] pt-3">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <div className="text-[11.5px] text-[var(--fg-dim)]">Chance {legs.length === 1 ? "it hits" : `all ${legs.length} hit`}</div>
                  <div className="text-[30px] font-semibold leading-none text-[var(--fg)]">{pct(m.hitAll, m.hitAll < 0.1 ? 1 : 0)}</div>
                  <div className="mt-1 text-[11.5px] text-[var(--fg-dim)]">{oneIn(m.hitAll)}</div>
                </div>
                <div className="text-right">
                  <div className="text-[11.5px] text-[var(--fg-dim)]">Fair payout</div>
                  <div className="num text-[20px] text-[var(--fg)]">{mult(m.fairPayout)}</div>
                  <div className="text-[11px] text-[var(--fg-dim)]">break-even point</div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[11px] text-[var(--fg-muted)]">{legs.length > 1 ? "Combo pays" : "App pays"}</span>
                  <Input
                    className="h-8"
                    placeholder={m.legProduct != null ? `${mult(m.legProduct)} (legs ×)` : "e.g. 29.4x"}
                    value={combo.comboPayout}
                    onChange={(e) => setComboPayout(e.target.value)}
                    aria-label="What your app pays for the whole combo"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[var(--fg-muted)]">Stake ($)</span>
                  <Input className="h-8" inputMode="decimal" value={combo.stake} onChange={(e) => setStake(e.target.value)} aria-label="Stake in dollars" />
                </label>
              </div>

              {m.ev == null ? (
                <p className="text-[12px] leading-relaxed text-[var(--fg-muted)]">
                  Type what your app pays (for each leg, or for the whole combo) to see if it&apos;s worth it. It&apos;s worth it at{" "}
                  <span className="num text-[var(--fg)]">{mult(m.fairPayout)}</span> or more.
                </p>
              ) : (
                <div className="space-y-2 rounded-md border border-[var(--border)] p-2.5 text-[12.5px] leading-relaxed">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--fg-muted)]">
                      At <span className="num text-[var(--fg)]">{mult(m.payout)}</span>
                    </span>
                    <EdgeBar value={m.ev} scale={0.1} text={`${signedPct(m.ev)} per $1`} />
                  </div>
                  <p className="text-[var(--fg-muted)]">
                    {m.ev >= 0 ? (
                      <>
                        Priced <span className="text-[var(--fg)]">in your favor</span>: the app pays more than the <span className="num">{mult(m.fairPayout)}</span>{" "}
                        the odds call for.
                      </>
                    ) : (
                      <>
                        Priced <span className="num text-[var(--fg)]">{(-m.ev * 100).toFixed(1)}%</span> against you. It&apos;s only worth it at{" "}
                        <span className="num text-[var(--fg)]">{mult(m.fairPayout)}</span> or more.
                      </>
                    )}
                  </p>
                  {stakeOk && winAmount != null ? (
                    <p className="text-[var(--fg-muted)]">
                      On <span className="num">{money(stake)}</span>: it returns <span className="num text-[var(--fg)]">{money(winAmount)}</span> {oneIn(m.hitAll)}{" "}
                      times, and the average result is{" "}
                      <span className="num text-[var(--fg)]">
                        {m.ev >= 0 ? "+" : ""}
                        {money(stake * m.ev)}
                      </span>{" "}
                      a bet.
                    </p>
                  ) : null}
                  {m.comboBoost != null && Math.abs(m.comboBoost) >= 0.005 ? (
                    <p className="text-[var(--fg-dim)]">
                      The combo pays <span className="num">{(Math.abs(m.comboBoost) * 100).toFixed(1)}%</span> {m.comboBoost > 0 ? "more" : "less"} than the legs
                      multiplied ({mult(m.legProduct)}).
                    </p>
                  ) : null}
                  {weak ? (
                    <p className="text-[var(--fg-dim)]">
                      Weakest leg: <span className="text-[var(--fg-muted)]">{legLabel(legs[weak.index]!.leg)}</span> ({signedPct(legs[weak.index]!.ev)}). Without it,
                      about <span className="num">{signedPct(weak.evWithout)}</span>
                      {m.comboBoost != null ? ", if the boost stays the same" : ""}.
                    </p>
                  ) : null}
                </div>
              )}

              {m.payout != null && stakeOk ? (
                saved && ledger.bets.some((b) => b.id === saved) ? (
                  <p className="flex items-center gap-1.5 text-[12px] text-[var(--fg-muted)]">
                    <Check size={13} className="text-[var(--good-text)]" aria-hidden /> Saved to{" "}
                    <Link href="/ledger" className="text-[var(--accent)] hover:underline">
                      My bets
                    </Link>
                    . It grades itself from the final scores.
                  </p>
                ) : (
                  <Button size="sm" variant="secondary" onClick={save} title="Track it in My bets; legs are graded from Kalshi's final scores">
                    <BookmarkPlus size={13} /> I placed this · save to My bets
                  </Button>
                )
              ) : null}

              <p className="text-[11px] leading-relaxed text-[var(--fg-dim)]">
                Assumes different games don&apos;t affect each other. Use the payout after any fees. Bonus cash changes the math.
                {pushes ? " A push is counted as a miss here; most apps drop that leg and shrink the payout instead." : ""}
                {legs.some((l) => !l.live) ? " * as of when added; open that league to refresh it." : ""}
              </p>
            </div>
          </>
        )}
      </CardBody>
    </Card>
  );
}

export function GamesView() {
  const { settings } = useSettings();
  const now = useNow(30_000);
  const [league, setLeague] = useState<GameLeague>("NBA");
  const [query, setQuery] = useState("");
  const { data, loading, reload } = useGames(league);
  const { combo, toggle } = useCombo();
  // Prices seen per league this visit, so combo legs from other leagues stay live.
  const [seen, setSeen] = useState<Partial<Record<GameLeague, GameBoardPayload>>>({});
  if (data && seen[data.league] !== data) setSeen((s) => ({ ...s, [data.league]: data }));

  const shown = data?.league === league ? data : null;
  const { fairs, byId } = useMemo(() => {
    const fairs = new Map<string, GameFair | null>();
    const byId = new Map<string, GameLine>();
    for (const b of Object.values(seen))
      for (const g of b?.games ?? []) {
        fairs.set(g.id, gameFair(g, settings.bookWeights));
        byId.set(g.id, g);
      }
    return { fairs, byId };
  }, [seen, settings.bookWeights]);

  const q = query.trim().toLowerCase();
  const games = (shown?.games ?? []).filter((g) => !q || `${g.away.name} ${g.home.name} ${g.away.code} ${g.home.code}`.toLowerCase().includes(q));

  const selected = (gameId: string, market: GameMarket, pick: LegPick) => combo.legs.some((l) => l.gameId === gameId && l.market === market && l.pick === pick);
  function pick({ g, market, pick, line }: PickTarget) {
    const c = chanceOf(g, fairs.get(g.id), { market, pick, line });
    if (!c) return;
    const prev = combo.legs.find((l) => comboKey(l) === comboKey({ gameId: g.id, market }));
    const team = pick === "away" ? g.away.name : pick === "home" ? g.home.name : pick === "over" ? "Over" : "Under";
    const opponent = pick === "away" ? g.home.name : pick === "home" ? g.away.name : "";
    // Re-tapping the same pick removes it, even if its line was edited in the checker.
    const sameLine = prev && prev.pick === pick ? prev.line : line;
    toggle({
      gameId: g.id,
      league: g.league,
      market,
      pick,
      line: market === "moneyline" ? null : sameLine,
      team,
      opponent,
      away: g.away.code,
      home: g.home.code,
      startsAt: g.startsAt,
      fairAtAdd: prev && prev.pick === pick ? prev.fairAtAdd : c.win,
      // Switching picks keeps nothing: the other side pays differently.
      payout: prev?.pick === pick ? prev.payout : "",
      addedAt: new Date().toISOString(),
    });
  }
  const chance = (leg: Pick<ComboLeg, "gameId" | "market" | "pick" | "line">) => chanceOf(byId.get(leg.gameId), fairs.get(leg.gameId), leg);

  const comboChances = combo.legs.map((l) => chance(l)?.win ?? null);
  const comboAll = comboChances.every((c) => c != null) ? comboChances.reduce<number>((p, c) => p * c!, 1) : null;
  const fetchedAge = now && shown?.fetchedAt ? ageSeconds(shown.fetchedAt, now) : null;
  const errors = (shown?.sources ?? []).filter((s) => !s.ok);
  const unit = gameLeague(league)?.unit ?? "points";

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[18px] font-semibold">Game lines</h1>
        <p className="max-w-3xl text-[12.5px] text-[var(--fg-muted)]">
          Winners, spreads and totals, priced by Kalshi and Polymarket traders with the house cut removed. Add picks to the combo checker and type in what
          your app pays to see whether it&apos;s worth it. Free: no PrizePicks API credits.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="League">
          {GAME_LEAGUES.map((l) => (
            <button
              key={l.id}
              role="tab"
              aria-selected={l.id === league}
              onClick={() => setLeague(l.id)}
              className={cn(
                "rounded border px-2.5 py-1 text-[12.5px]",
                l.id === league ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--fg)]" : "border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--fg)]",
              )}
            >
              {l.label}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]" aria-hidden />
          <Input className="h-8 w-48 pl-7 text-[12.5px]" placeholder="Find a team" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Find a team" />
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {(shown?.sources ?? []).map((s) => (
            <StatusPill
              key={`${s.venue}-${s.what ?? "winner"}`}
              state={s.ok ? lineFreshness(fetchedAge) : "stale"}
              label={s.ok ? `${VENUE_LABEL[s.venue]}${s.what ? ` ${s.what}` : ""} · ${s.priced} games` : `${VENUE_LABEL[s.venue]}${s.what ? ` ${s.what}` : ""} down`}
              title={s.error}
            />
          ))}
          {shown?.fetchedAt ? <span className="text-[11.5px] text-[var(--fg-dim)]">Prices {ago(fetchedAge)}</span> : null}
          <Button size="sm" variant="ghost" className="h-7 px-2 text-[11.5px]" disabled={loading} onClick={() => void reload()}>
            <RefreshCw size={12} className={loading ? "animate-spin" : undefined} />
            Check again · free
          </Button>
        </div>
      </div>

      {errors.length > 0 ? (
        <div className="text-[12px] text-[var(--fg-muted)]">
          {errors.map((e) => e.error).join(" · ")}. {shown?.games.length ? "Showing what loaded." : "Try again in a minute."}
        </div>
      ) : null}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card className="min-w-0">
          {!shown && loading ? (
            <CardBody className="text-[13px] text-[var(--fg-dim)]">Loading games…</CardBody>
          ) : games.length === 0 ? (
            <CardBody className="text-[13px] text-[var(--fg-muted)]">{q ? `No ${league} team matches "${query}".` : `No open ${league} games in the next four days.`}</CardBody>
          ) : (
            <GamesTable games={games} fairs={fairs} now={now} selected={selected} onPick={pick} />
          )}
        </Card>
        <div id="combo-checker" className="scroll-mt-16 xl:sticky xl:top-16">
          <ComboChecker chance={chance} now={now} />
        </div>
      </div>
      {combo.legs.length > 0 ? (
        <FloatingBar targetId="combo-checker">
          <span className="num">{combo.legs.length}</span> leg{combo.legs.length === 1 ? "" : "s"} in your combo
          {comboAll != null ? (
            <>
              {" "}· all hit <span className="num font-semibold">{pct(comboAll, 0)}</span>
            </>
          ) : null}
        </FloatingBar>
      ) : null}

      <div className="grid gap-3 text-[12px] leading-relaxed text-[var(--fg-muted)] md:grid-cols-2 xl:grid-cols-4">
        <p>
          <span className="text-[var(--fg)]">Market chance</span> is what traders on Kalshi and Polymarket price, averaged, with the house cut removed. It&apos;s the best
          free estimate of the real odds. ± is half the bid/ask spread: smaller is more certain.
        </p>
        <p>
          <span className="text-[var(--fg)]">Spreads and totals</span> come from Kalshi&apos;s ladders (&ldquo;wins by over 8.5&rdquo;, &ldquo;over 226.5 {unit}&rdquo;). The desk
          reads any line between two of its prices, so type your app&apos;s exact line. It won&apos;t guess past the last one Kalshi lists.
        </p>
        <p>
          <span className="text-[var(--fg)]">Fair payout</span> is what a pick would pay if nobody took a cut (1 ÷ chance). If your app pays more, the pick is in your
          favor. Prediction-market apps usually pay a little less.
        </p>
        <p>
          <span className="text-[var(--fg)]">Combos multiply</span> the chances and the cuts. A 1–3% cut per leg becomes 5–15% on a 5-leg combo, which is why big payouts
          rarely beat the odds.
        </p>
      </div>
    </div>
  );
}
