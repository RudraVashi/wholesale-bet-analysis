"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useSettings, useStatus } from "@/lib/client/desk";
import { money, pct } from "@/lib/format";
import { sizeStake } from "@/lib/pricing/ev";
import { entryKey, entryLabel, evaluateEntry } from "@/lib/pricing/pickem";
import { swingsOf } from "@/lib/swings";

const number = (raw: string) => (raw.trim() === "" ? NaN : Number(raw));

/** What a stretch of entries can do to a budget, even with every chance exactly right. */
export function SwingsCard() {
  const { settings } = useSettings();
  const { payouts } = useStatus();
  const [key, setKey] = useState("power-3");
  const [chance, setChance] = useState("57");
  const [stake, setStake] = useState("");
  const [count, setCount] = useState("60");

  const entry = payouts.entries.find((e) => entryKey(e) === key) ?? payouts.entries[0]!;
  const p = number(chance) / 100;
  const result = p > 0 && p < 1 ? evaluateEntry(new Array(entry.picks).fill(p), entry) : null;
  const suggested = result ? sizeStake(result.kelly, 1, settings.kellyMultiplier, settings.maxEntryPct) : 0;
  const share = stake.trim() === "" ? suggested || settings.maxEntryPct : number(stake) / 100;
  const entries = Math.round(number(count));
  const asked = useDeferredValue(result && share > 0 && share <= 1 && entries >= 1 && entries <= 1000 ? { result, share, entries } : null);
  const s = useMemo(
    () => asked && swingsOf(asked.result.dist.map((d, hits) => ({ p: d, pays: asked.result.entry.payouts.find((x) => x.hits === hits)?.multiplier ?? 0 })), { entries: asked.entries, stake: asked.share }),
    [asked],
  );

  const dollars = (x: number) => money(x * settings.bankroll, 0);
  const rows: [string, string, string][] = s
    ? [
        ["Unlucky (1 in 20 do worse)", dollars(s.low), `${s.low.toFixed(2)}×`],
        ["Typical", dollars(s.typical), `${s.typical.toFixed(2)}×`],
        ["Lucky (1 in 20 do better)", dollars(s.high), `${s.high.toFixed(2)}×`],
      ]
    : [];
  const field = (label: string, input: React.ReactNode) => (
    <label className="block text-[12px] text-[var(--fg-muted)]">
      {label}
      <div className="mt-1">{input}</div>
    </label>
  );

  return (
    <Card className="lg:col-span-2">
      <CardHeader className="text-[16px] font-semibold">What the swings look like</CardHeader>
      <CardBody className="space-y-3">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {field(
            "Entry",
            <Select className="h-8" value={key} onChange={(e) => setKey(e.target.value)}>
              {payouts.entries.map((e) => (
                <option key={entryKey(e)} value={entryKey(e)}>
                  {entryLabel(e)}
                </option>
              ))}
            </Select>,
          )}
          {field("Chance of each pick, in %", <Input className="h-8" inputMode="decimal" value={chance} onChange={(e) => setChance(e.target.value)} />)}
          {field(
            "Share of the budget on each, in %",
            <Input className="h-8" inputMode="decimal" placeholder={((suggested || settings.maxEntryPct) * 100).toFixed(2)} value={stake} onChange={(e) => setStake(e.target.value)} />,
          )}
          {field("Entries played", <Input className="h-8" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />)}
        </div>
        {s && asked ? (
          <div className="grid gap-x-8 gap-y-3 md:grid-cols-2">
            <div className="overflow-x-auto">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th>After {asked.entries} entries</th>
                    <th className="r">{dollars(1)} is</th>
                    <th className="r">Times the start</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([label, now, x]) => (
                    <tr key={label}>
                      <td>{label}</td>
                      <td className="r num text-[var(--fg)]">{now}</td>
                      <td className="r num">{x}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="space-y-1.5 text-[13px] leading-relaxed text-[var(--fg-muted)]">
              <li>
                <span className="num text-[var(--fg)]">{pct(s.down, 0)}</span> of runs end below where they started.
              </li>
              <li>
                On the way, a drop of <span className="num text-[var(--fg)]">{pct(s.drop, 0)}</span> from the high point is normal, and 1 in 20 runs drops{" "}
                <span className="num text-[var(--fg)]">{pct(s.worstDrop, 0)}</span>.
              </li>
              <li>
                Expect about <span className="num text-[var(--fg)]">{s.dry}</span> entries in a row without a win at some point.
              </li>
              <li className="text-[var(--fg-dim)]">
                4,000 made-up runs with every chance exactly right. Real ones are a little off, so real swings are wider. Pick a share whose 1-in-20 drop you could live
                with.
              </li>
            </ul>
          </div>
        ) : (
          <div className="text-[13px] text-[var(--fg-dim)]">Enter a chance between 1 and 99, a share up to 100, and 1 to 1,000 entries.</div>
        )}
      </CardBody>
    </Card>
  );
}
