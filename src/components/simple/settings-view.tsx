"use client";

import { AlertsCard } from "@/components/settings/alerts-card";
import { AppsCard } from "@/components/settings/apps-card";
import { BackupCard } from "@/components/settings/backup-card";
import { PregameCard } from "@/components/settings/pregame-card";
import { LimitsCard, NumField, PhoneCard } from "@/components/settings/settings-view";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { useSettings } from "@/lib/client/desk";
import { useHashTarget } from "@/lib/client/use-hash";
import { useView } from "@/lib/client/view";
import { pct } from "@/lib/format";

/** The same sizes as on the Analysis side, in words. */
const BOLDNESS: [number, string][] = [
  [0.1, "Very careful"],
  [0.2, "Careful"],
  [0.25, "Normal"],
  [0.33, "A bit bolder"],
  [0.5, "Bold"],
  [1, "All out (not recommended)"],
];

/** The settings that matter to everyone: the budget, limits, alerts, your apps, the check before games, the phone and a backup. */
export function SimpleSettings() {
  const { settings, update, hydrated } = useSettings();
  const { setView } = useView();
  useHashTarget(hydrated);
  if (!hydrated) return null;
  const { bankroll, maxEntryPct, kellyMultiplier } = settings;
  return (
    <div className="mx-auto max-w-[1120px] space-y-5" key={JSON.stringify(settings)}>
      <div>
        <h1 className="text-[24px] font-semibold leading-tight text-[var(--fg)]">Settings</h1>
        <p className="mt-1 text-[15px] text-[var(--fg-muted)]">Saved as you go, and shared with your other devices.</p>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="text-[16px] font-semibold">Your budget</CardHeader>
          <CardBody className="space-y-4">
            <NumField
              label="Betting budget ($)"
              value={bankroll}
              onCommit={(v) => update({ bankroll: v })}
              hint="Money set aside for betting that you can afford to lose. The desk's suggested amounts are small slices of it."
            />
            <NumField
              label="Most to put on one entry ($)"
              value={Math.round(bankroll * maxEntryPct * 100) / 100}
              onCommit={(v) => {
                if (bankroll > 0) update({ maxEntryPct: Math.min(1, v / bankroll) });
              }}
              hint={`${pct(maxEntryPct, 1)} of your budget. The desk never suggests more than this.`}
            />
            <label className="block text-[13px] text-[var(--fg-muted)]">
              How bold the suggested amounts are
              <Select className="mt-1" value={kellyMultiplier} onChange={(e) => update({ kellyMultiplier: Number(e.target.value) })}>
                {BOLDNESS.map(([k, word]) => (
                  <option key={k} value={k}>
                    {word}
                  </option>
                ))}
              </Select>
              <span className="mt-1 block text-[13px] text-[var(--fg-dim)]">
                The chances are estimates, so smaller amounts last longer.
              </span>
            </label>
          </CardBody>
        </Card>
        <LimitsCard />
        <AlertsCard />
        <AppsCard />
        <PregameCard />
        <PhoneCard />
        <BackupCard />
      </div>
      <p className="text-[14px] text-[var(--fg-muted)]">
        How chances are worked out, sportsbook weights, fees and API credits are on the Analysis side.{" "}
        <Button variant="secondary" size="sm" className="ml-1 h-9 text-[13px]" onClick={() => setView("analysis")}>
          Open those settings
        </Button>
      </p>
    </div>
  );
}
