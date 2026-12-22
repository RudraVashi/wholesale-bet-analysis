"use client";

import { useState } from "react";
import { SwingsCard } from "@/components/calc/swings-card";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EdgeBar } from "@/components/ui/edge-bar";
import { Input } from "@/components/ui/input";
import { PageHead } from "@/components/ui/page-head";
import { Select } from "@/components/ui/select";
import { Term } from "@/components/ui/term";
import { useSettings, useStatus } from "@/lib/client/desk";
import { americanFromDecimal, money, pct, signedPct } from "@/lib/format";
import { devig, overround } from "@/lib/pricing/devig";
import { evFromDecimal, exchangeFee, kellyFraction, sizeStake } from "@/lib/pricing/ev";
import { americanToDecimal, probToAmerican } from "@/lib/pricing/odds";
import { entryLabel, rankEntries } from "@/lib/pricing/pickem";
import type { DevigMethod } from "@/lib/types";

type Fmt = "american" | "decimal" | "cents";

function toDecimal(raw: string, fmt: Fmt): number | null {
  const n = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(n)) return null;
  if (fmt === "american") return Math.abs(n) >= 100 ? americanToDecimal(n) : null;
  if (fmt === "decimal") return n > 1 ? n : null;
  return n > 0 && n < 100 ? 100 / n : null;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-[12px] text-[var(--fg-muted)]">
      {label}
      <div className="mt-1">{children}</div>
    </label>
  );
}

function PriceInput({ value, fmt, onValue, onFmt, label }: { value: string; fmt: Fmt; onValue: (v: string) => void; onFmt: (f: Fmt) => void; label: string }) {
  return (
    <Field label={label}>
      <div className="flex gap-1">
        <Select className="h-8 w-[74px] px-1.5" value={fmt} onChange={(e) => onFmt(e.target.value as Fmt)} aria-label={`${label} format`}>
          <option value="american">US</option>
          <option value="decimal">Dec</option>
          <option value="cents">¢</option>
        </Select>
        <Input className="h-8" value={value} onChange={(e) => onValue(e.target.value)} />
      </div>
    </Field>
  );
}

const Out = ({ k, v }: { k: string; v: React.ReactNode }) => (
  <div className="flex justify-between gap-4 border-b border-[var(--grid)] py-1 text-[13px] last:border-0">
    <span className="text-[var(--fg-muted)]">{k}</span>
    <span className="num">{v}</span>
  </div>
);

export function CalcView() {
  const { settings } = useSettings();
  const { payouts } = useStatus();

  const [conv, setConv] = useState("-110");
  const [convFmt, setConvFmt] = useState<Fmt>("american");
  const convDec = toDecimal(conv, convFmt);

  const [a, setA] = useState("-125");
  const [b, setB] = useState("+105");
  const decA = toDecimal(a, "american");
  const decB = toDecimal(b, "american");
  const implied = decA && decB ? [1 / decA, 1 / decB] : null;

  const [price, setPrice] = useState("+120");
  const [priceFmt, setPriceFmt] = useState<Fmt>("american");
  const [venue, setVenue] = useState("sportsbook");
  const [fair, setFair] = useState("48");
  const quoted = toDecimal(price, priceFmt);
  const contract = priceFmt === "cents" && quoted ? 1 / quoted : null;
  const fee = contract != null && venue !== "sportsbook" ? exchangeFee(venue, contract, settings.fees) : 0;
  const net = contract != null ? 1 / (contract + fee) : quoted;
  const fairP = Number(fair) / 100;
  const fairOk = fairP > 0 && fairP < 1;

  const [legsRaw, setLegsRaw] = useState("58, 57, 56, 59, 55");
  const legProbs = legsRaw
    .split(/[,\s]+/)
    .map((x) => Number(x) / 100)
    .filter((x) => x > 0 && x < 1);
  const ranked = legProbs.length >= 2 && legProbs.length <= 6 ? rankEntries(legProbs, payouts) : [];

  return (
    <div className="space-y-4">
      <PageHead title="Calculators">For bets the Board doesn&apos;t carry: game lines, futures, any Kalshi or Polymarket contract.</PageHead>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="text-[16px] font-semibold">Odds converter</CardHeader>
          <CardBody className="space-y-3">
            <PriceInput label="Price" value={conv} fmt={convFmt} onValue={setConv} onFmt={setConvFmt} />
            <div>
              <Out k="American" v={americanFromDecimal(convDec)} />
              <Out k="Decimal" v={convDec ? convDec.toFixed(3) : "—"} />
              <Out k="Implied probability" v={convDec ? pct(1 / convDec, 2) : "—"} />
              <Out k="Contract price" v={convDec ? `${(100 / convDec).toFixed(1)}¢` : "—"} />
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader className="text-[16px] font-semibold">De-vig a two-way market</CardHeader>
          <CardBody className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Field label="Side A (American)">
                <Input className="h-8" value={a} onChange={(e) => setA(e.target.value)} />
              </Field>
              <Field label="Side B (American)">
                <Input className="h-8" value={b} onChange={(e) => setB(e.target.value)} />
              </Field>
            </div>
            {implied ? (
              <div>
                <Out k="Hold (overround)" v={pct(overround(implied), 2)} />
                {(["multiplicative", "additive", "power"] as DevigMethod[]).map((m) => {
                  const [pa, pb] = devig(implied, m);
                  return (
                    <Out
                      key={m}
                      k={`${m[0]!.toUpperCase()}${m.slice(1)}${m === settings.devigMethod ? " (your default)" : ""}`}
                      v={`A ${pct(pa, 2)} (${americanFromDecimal(1 / pa!)}) · B ${pct(pb, 2)} (${americanFromDecimal(1 / pb!)})`}
                    />
                  );
                })}
              </div>
            ) : (
              <div className="text-[13px] text-[var(--fg-dim)]">Enter both sides as American odds, e.g. -125 and +105.</div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader className="text-[16px] font-semibold">EV and stake</CardHeader>
          <CardBody className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <div className="col-span-2 sm:col-span-1">
                <PriceInput label="Your price" value={price} fmt={priceFmt} onValue={setPrice} onFmt={setPriceFmt} />
              </div>
              <Field label="Venue (fees)">
                <Select className="h-8" value={venue} onChange={(e) => setVenue(e.target.value)}>
                  <option value="sportsbook">Sportsbook</option>
                  <option value="kalshi">Kalshi</option>
                  <option value="polymarket">Polymarket</option>
                  <option value="novig">Novig</option>
                </Select>
              </Field>
              <Field label="Fair probability %">
                <Input className="h-8" value={fair} onChange={(e) => setFair(e.target.value)} />
              </Field>
            </div>
            {net && fairOk ? (
              <div>
                {fee > 0 ? <Out k="Fee per contract" v={`${(fee * 100).toFixed(2)}¢`} /> : null}
                <Out k="All-in price" v={`${americanFromDecimal(net)} · break-even ${pct(1 / net, 2)}`} />
                <Out k="Fair odds" v={`${probToAmerican(fairP) > 0 ? "+" : ""}${probToAmerican(fairP)}`} />
                <Out k="EV per $1" v={<EdgeBar value={evFromDecimal(fairP, net)} scale={0.1} text={signedPct(evFromDecimal(fairP, net), 2)} />} />
                <Out k="Full Kelly" v={pct(kellyFraction(fairP, net), 2)} />
                <Out
                  k={`Stake (${settings.kellyMultiplier}× Kelly, cap ${pct(settings.maxBetPct, 1)})`}
                  v={money(sizeStake(kellyFraction(fairP, net), settings.bankroll, settings.kellyMultiplier, settings.maxBetPct))}
                />
              </div>
            ) : (
              <div className="text-[13px] text-[var(--fg-dim)]">Enter a price and your fair probability (from a de-vigged sharp market, not a hunch).</div>
            )}
            {priceFormat(priceFmt)}
          </CardBody>
        </Card>

        <Card>
          <CardHeader className="text-[16px] font-semibold">PrizePicks entry pricer</CardHeader>
          <CardBody className="space-y-3">
            <Field label="Fair probability of each leg, in % (2 to 6 legs)">
              <Input className="h-8" value={legsRaw} onChange={(e) => setLegsRaw(e.target.value)} />
            </Field>
            {ranked.length ? (
              <div className="overflow-x-auto"><table className="desk-table">
                <thead>
                  <tr>
                    <th>Entry</th>
                    <th className="r max-sm:hidden">
                      <Term id="breakEven">Break-even</Term>
                    </th>
                    <th className="r">
                      <Term id="ev">EV</Term>
                    </th>
                    <th className="r">Chance to profit</th>
                    <th className="r">
                      <Term id="kelly">Stake</Term>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {ranked.map((r) => (
                    <tr key={`${r.entry.entryType}-${r.entry.picks}`}>
                      <td>{entryLabel(r.entry)}</td>
                      <td className="r num max-sm:hidden">{pct(r.entry.breakEven, 2)}</td>
                      <td className="r">
                        <EdgeBar value={r.ev} scale={0.2} text={signedPct(r.ev)} />
                      </td>
                      <td className="r num">{pct(r.pProfit)}</td>
                      <td className="r num">{money(sizeStake(r.kelly, settings.bankroll, settings.kellyMultiplier, settings.maxEntryPct))}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            ) : (
              <div className="text-[13px] text-[var(--fg-dim)]">Enter 2 to 6 probabilities, e.g. 58, 57, 56.</div>
            )}
          </CardBody>
        </Card>

        <SwingsCard />
      </div>
    </div>
  );
}

function priceFormat(fmt: Fmt) {
  return fmt === "cents" ? (
    <div className="text-[12px] text-[var(--fg-dim)]">Contract prices are cents per $1 payout; the venue fee is added from your Settings.</div>
  ) : null;
}
