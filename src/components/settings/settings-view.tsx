"use client";

import { useState } from "react";
import { AlertsCard } from "@/components/settings/alerts-card";
import { AppsCard } from "@/components/settings/apps-card";
import { BackupCard } from "@/components/settings/backup-card";
import { ExtraBooksCard } from "@/components/settings/extra-books-card";
import { PregameCard } from "@/components/settings/pregame-card";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHead } from "@/components/ui/page-head";
import { Select } from "@/components/ui/select";
import { StatusPill } from "@/components/ui/status";
import { useSettings, useStatus } from "@/lib/client/desk";
import { useLimits } from "@/lib/client/limits";
import { useHashTarget } from "@/lib/client/use-hash";
import { useNow } from "@/lib/client/use-now";
import { ago, ageSeconds, clock, lineFreshness, pct, signedMoney, startTime, utcDate } from "@/lib/format";
import { entryKey, entryLabel } from "@/lib/pricing/pickem";
import type { DeskSettings } from "@/lib/settings";
import { BOOKS, type BookId, type DevigMethod } from "@/lib/types";

export function NumField({
  label,
  hint,
  value,
  onCommit,
  scale = 1,
  step = "any",
}: {
  label: string;
  hint?: string;
  value: number;
  onCommit: (v: number) => void;
  /** Display multiplier, e.g. 100 to edit a fraction as a percent. */
  scale?: number;
  step?: string;
}) {
  return (
    <label className="block text-[13px] text-[var(--fg-muted)]">
      {label}
      <Input
        className="mt-1 h-8"
        type="number"
        step={step}
        defaultValue={Math.round(value * scale * 1000) / 1000}
        onBlur={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n) && n >= 0) onCommit(n / scale);
        }}
      />
      {hint ? <span className="mt-1 block text-[12px] text-[var(--fg-dim)]">{hint}</span> : null}
    </label>
  );
}

/** Limits and breaks, which every page then warns about. */
export function LimitsCard() {
  const { settings, update } = useSettings();
  const limits = useLimits();
  const takeBreak = (days: number) => update({ breakUntil: new Date(Date.now() + days * 86_400_000).toISOString() });
  return (
    <Card id="limits" className="scroll-mt-20">
      <CardHeader className="card-title">Your limits</CardHeader>
      <CardBody className="space-y-3 text-[13px]">
        <p className="text-[var(--fg-muted)]">
          Set these while you&apos;re calm. The desk warns you on every page when you get close, and asks before logging anything past them. It
          can&apos;t stop you entering on PrizePicks; PrizePicks has its own deposit limits and self-exclusion in its app settings.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <NumField
            label="Weekly loss limit ($)"
            step="10"
            value={settings.weeklyLossLimit}
            onCommit={(v) => update({ weeklyLossLimit: Math.round(v) })}
            hint={
              limits
                ? `Last 7 days: ${signedMoney(limits.net7)}${settings.weeklyLossLimit ? "" : " · 0 turns it off"}`
                : "0 turns it off"
            }
          />
          <NumField
            label="Bets and entries per day"
            step="1"
            value={settings.dailyEntryLimit}
            onCommit={(v) => update({ dailyEntryLimit: Math.round(v) })}
            hint={limits ? `Logged today: ${limits.entriesToday}${settings.dailyEntryLimit ? "" : " · 0 turns it off"}` : "0 turns it off"}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
          {limits?.onBreak && limits.breakUntil ? (
            <>
              <span>
                On a break until <span className="font-medium">{startTime(limits.breakUntil)}</span>.
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  if (window.confirm("End your break early? You set it for a reason.")) update({ breakUntil: null });
                }}
              >
                End it early
              </Button>
            </>
          ) : (
            <>
              <span className="text-[var(--fg-muted)]">Take a break:</span>
              {[
                [1, "24 hours"],
                [3, "3 days"],
                [7, "A week"],
                [30, "30 days"],
              ].map(([d, label]) => (
                <Button key={d} size="sm" variant="secondary" onClick={() => takeBreak(d as number)}>
                  {label}
                </Button>
              ))}
            </>
          )}
        </div>
        <p className="text-[12px] text-[var(--fg-dim)]">
          Limits count bets in your ledger, so they only work if you log what you enter. If betting stops being fun, the National Problem
          Gambling Helpline is 1-800-GAMBLER (call or text, free, 24/7).
        </p>
      </CardBody>
    </Card>
  );
}

export function PhoneCard() {
  return (
    <Card>
      <CardHeader className="card-title">Use it on your phone</CardHeader>
      <CardBody className="space-y-2 text-[13px] leading-relaxed text-[var(--fg-muted)]">
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>
            On this PC, run <code className="num text-[var(--fg)]">npm run phone</code> in the project folder and leave the window open. It prints an
            address like <span className="num text-[var(--fg)]">http://192.168.1.20:43128</span> and your passcode.
          </li>
          <li>On your phone, on the same Wi-Fi, open that address and enter the passcode. The phone stays unlocked for six months.</li>
          <li>
            Add it to your home screen: on iPhone, Share → Add to Home Screen; on Android, the ⋮ menu → Add to Home screen. It then opens full
            screen like an app.
          </li>
        </ol>
        <p>
          Your slip, bets, Pick of the Day record, combo and these settings sync between the PC and the phone automatically. The phone only
          works while your PC is on and running it. If it can&apos;t connect, allow Node.js when Windows Firewall asks, and set your Wi-Fi to a
          Private network on this PC.
        </p>
      </CardBody>
    </Card>
  );
}

export function SettingsView() {
  const { settings, update, reset, hydrated } = useSettings();
  const { status, payouts, reload } = useStatus();
  const [cleared, setCleared] = useState<string | null>(null);
  const now = useNow(30_000);
  const set = (patch: Partial<DeskSettings>) => update(patch);
  useHashTarget(hydrated);

  async function clearCache() {
    const res = await fetch("/api/status", { method: "DELETE" });
    const json = (await res.json()) as { cleared?: number };
    setCleared(`Cleared ${json.cleared ?? 0} cached responses. The next board refresh will spend credits.`);
    void reload();
  }

  if (!hydrated) return <div className="text-[14px] text-[var(--fg-dim)]">Loading settings…</div>;

  const usage = status?.usage;
  const covAge = now ? ageSeconds(status?.coverageObservedAt, now) : null;

  return (
    <div className="space-y-4" key={JSON.stringify(settings)}>
      <PageHead
        title="Settings"
        actions={
          <Button size="sm" variant="ghost" onClick={reset}>
            Reset to defaults
          </Button>
        }
      >
        Saved, and the same for every device that opens this address. Pricing changes apply right away and spend no credits.
      </PageHead>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="card-title">Bankroll and sizing</CardHeader>
          <CardBody className="grid grid-cols-2 gap-3">
            <NumField label="Bankroll ($)" value={settings.bankroll} onCommit={(v) => set({ bankroll: v })} hint="Money set aside for betting only" />
            <label className="block text-[13px] text-[var(--fg-muted)]">
              Kelly multiplier
              <Select className="mt-1 h-8" value={settings.kellyMultiplier} onChange={(e) => set({ kellyMultiplier: Number(e.target.value) })}>
                {[0.1, 0.2, 0.25, 0.33, 0.5, 1].map((k) => (
                  <option key={k} value={k}>
                    {k === 1 ? "Full Kelly (aggressive)" : `${k}× Kelly`}
                  </option>
                ))}
              </Select>
              <span className="mt-1 block text-[12px] text-[var(--fg-dim)]">Fair values carry error; most pros bet ¼ Kelly or less</span>
            </label>
            <NumField label="Max straight bet (% of bankroll)" scale={100} value={settings.maxBetPct} onCommit={(v) => set({ maxBetPct: v })} />
            <NumField label="Max pick'em entry (% of bankroll)" scale={100} value={settings.maxEntryPct} onCommit={(v) => set({ maxEntryPct: v })} />
            <NumField label="Min leg edge (probability points)" scale={100} value={settings.minEdge} onCommit={(v) => set({ minEdge: v })} hint="Legs below this are not counted as plays" />
            <NumField label="Min straight-bet EV (%)" scale={100} value={settings.minEv} onCommit={(v) => set({ minEv: v })} />
          </CardBody>
        </Card>

        <LimitsCard />

        <Card>
          <CardHeader className="card-title">Fair value model</CardHeader>
          <CardBody className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-[13px] text-[var(--fg-muted)]">
                De-vig method
                <Select className="mt-1 h-8" value={settings.devigMethod} onChange={(e) => set({ devigMethod: e.target.value as DevigMethod })}>
                  <option value="power">Power (shades longshots)</option>
                  <option value="multiplicative">Multiplicative</option>
                  <option value="additive">Additive</option>
                </Select>
              </label>
              <label className="block text-[13px] text-[var(--fg-muted)]">
                Board break-even entry
                <Select className="mt-1 h-8" value={settings.entryKey} onChange={(e) => set({ entryKey: e.target.value })}>
                  {payouts.entries.map((e) => (
                    <option key={entryKey(e)} value={entryKey(e)}>
                      {entryLabel(e)} · {pct(e.breakEven, 2)}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
            <div>
              <div className="mb-1 text-[13px] text-[var(--fg-muted)]">Venue weights in the consensus (0 = ignore)</div>
              <div className="grid grid-cols-5 gap-2">
                {(Object.keys(BOOKS) as BookId[]).map((b) => (
                  <NumField
                    key={b}
                    label={BOOKS[b].label}
                    value={settings.bookWeights[b]}
                    onCommit={(v) => set({ bookWeights: { ...settings.bookWeights, [b]: v } })}
                  />
                ))}
              </div>
              <div className="mt-1 text-[12px] text-[var(--fg-dim)]">
                Exchanges use the two-sided midpoint (skipped when the spread is over 15¢). Books are de-vigged only when both sides are quoted.
                Polymarket&apos;s weight is for game winners only: almost nobody trades player props there, so those prices never count.
                Pinnacle, DraftKings, Caesars, BetMGM, ESPN BET and Bovada are the extra books (below). Cheat-sheet lines are priced on the server with
                the weights, de-vig method and switch below last synced from your devices. Testing other weights on finished games gained nothing, so the
                defaults are fine.
              </div>
            </div>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={settings.allowInterpolation} onChange={(e) => set({ allowInterpolation: e.target.checked })} />
              Use prices at other numbers: move them to PrizePicks&apos; number (tested on finished NBA, NFL and NHL games), or read between two numbers
              for other stats
            </label>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={settings.includeStale} onChange={(e) => set({ includeStale: e.target.checked })} />
              Include prices the API marks stale (not recommended)
            </label>
          </CardBody>
        </Card>

        <Card>
          <CardHeader className="card-title">Exchange fees</CardHeader>
          <CardBody className="grid grid-cols-3 gap-3">
            <NumField
              label="Kalshi coefficient"
              value={settings.fees.kalshiCoef}
              onCommit={(v) => set({ fees: { ...settings.fees, kalshiCoef: v } })}
              hint="Fee = coef × p × (1 − p) per contract"
            />
            <NumField
              label="Polymarket fee (% of price)"
              scale={100}
              value={settings.fees.polymarketPct}
              onCommit={(v) => set({ fees: { ...settings.fees, polymarketPct: v } })}
            />
            <NumField
              label="Novig fee (% of price)"
              scale={100}
              value={settings.fees.novigPct}
              onCommit={(v) => set({ fees: { ...settings.fees, novigPct: v } })}
            />
            <div className="col-span-3 text-[12px] text-[var(--fg-dim)]">Check each venue&apos;s current fee schedule; these change and differ by market.</div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader className="flex items-center justify-between card-title">
            <span>Data: PrizePicks API</span>
            <StatusPill
              state={!status ? "unknown" : !status.configured || status.error ? "warn" : lineFreshness(covAge)}
              label={!status ? "Checking" : !status.configured ? "Key missing" : status.error ? status.error.code.replaceAll("_", " ") : `API feed ${status.sourceStatus ?? "unknown"}`}
            />
          </CardHeader>
          <CardBody className="space-y-3 text-[13px]">
            <div className="grid grid-cols-3 gap-3">
              <div>
                <div className="text-[12px] text-[var(--fg-muted)]">Credits left</div>
                <div className="num text-[22px]">
                  {usage?.creditsRemaining ?? "?"} / {usage?.creditsLimit ?? "?"}
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[var(--fg-muted)]">Resets</div>
                <div className="num">{usage?.resetAt ? `${utcDate(usage.resetAt)} UTC` : "—"}</div>
              </div>
              <NumField label="Keep in reserve" value={settings.creditReserve} step="1" onCommit={(v) => set({ creditReserve: Math.round(v) })} />
            </div>
            <div className="text-[var(--fg-muted)]">
              With a PropLine key your picks don&apos;t need these: PrizePicks&apos; whole board comes free with it. Each board page (100 priced
              props) costs 5 credits, and 100 of a game time&apos;s lines cost 1. Coverage and the payout table are free.
              Nothing is spent unless you press a button, apart from the check before games (below), which keeps to its own limit. Answers are
              kept in <code className="num">.cache/</code>. Free plan prices run 5–10 minutes behind.{" "}
              <a className="link" href="https://prizepicksapi.com/pricing" target="_blank" rel="noreferrer">
                Plans
              </a>
            </div>
            {status?.error ? <div className="text-[var(--fg)]">{status.error.message}</div> : null}
            <div className="text-[var(--fg-muted)]">
              Coverage read {covAge != null ? ago(covAge) : "—"}
              {status?.coverageObservedAt ? ` (${clock(status.coverageObservedAt)})` : ""}. Payout table:{" "}
              {payouts.fallback ? "bundled copy" : "live"}, retrieved {payouts.retrievedAt ?? "?"}
              {payouts.sourceUrl ? (
                <>
                  {" "}
                  from{" "}
                  <a className="link" href={payouts.sourceUrl} target="_blank" rel="noreferrer">
                    PrizePicks
                  </a>
                </>
              ) : null}
              .
            </div>
            <div>
              <div className="mb-1 text-[12px] text-[var(--fg-muted)]">Cached boards</div>
              {status?.cachedLeagues.length ? (
                <ul className="num space-y-0.5">
                  {status.cachedLeagues.map((c) => (
                    <li key={c.league}>
                      {c.league}: {c.rows} rows, fetched {now ? ago(ageSeconds(c.fetchedAt, now)) : "—"}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="text-[var(--fg-dim)]">None</div>
              )}
            </div>
            <div className="flex items-center gap-3">
              <Button size="sm" variant="outline" onClick={clearCache}>
                Clear cached responses
              </Button>
              {cleared ? <span className="text-[var(--fg-muted)]">{cleared}</span> : null}
            </div>
          </CardBody>
        </Card>

        <PregameCard />

        <ExtraBooksCard now={now} />

        <BackupCard />

        <AlertsCard />
        <AppsCard />
        <PhoneCard />
      </div>
    </div>
  );
}
