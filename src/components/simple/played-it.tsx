"use client";

import { Check } from "lucide-react";
import { useId, useState } from "react";
import { FIELD } from "@/components/simple/payout-check";
import { Button } from "@/components/ui/button";
import { useLedger } from "@/lib/client/desk";
import { money } from "@/lib/format";
import { canGrade } from "@/lib/grade";
import type { LedgerBet } from "@/lib/ledger";
import { amend } from "@/lib/plays";
import { cn } from "@/lib/utils";

const dollars = (x: number) => money(x, Number.isInteger(x) ? 0 : 2);
const LINK = "h-11 px-2 text-[15px] font-bold text-[var(--tint-fg)] hover:underline";

/**
 * "I played it" in one tap: the entry goes in your results with the amount on the button, which can be changed or
 * taken back right there. Nothing is placed from here.
 */
export function PlayedIt({
  saved,
  amount,
  pays,
  word = "I played it",
  tells,
  over,
  onSave,
  className,
}: {
  /** The entry as it was saved, once it is. */
  saved: LedgerBet | null;
  /** What the button saves. */
  amount: number;
  /** What it usually pays when every pick hits. Null when it pays several ways, so there's no one number to put in. */
  pays: number | null;
  word?: string;
  /** The phone gets the result. */
  tells?: boolean;
  /** Its games are done. */
  over?: boolean;
  onSave: (amount: number) => void;
  className?: string;
}) {
  const { remove } = useLedger();
  const [changing, setChanging] = useState(false);
  const scores = saved?.legs?.every((l) => l.prop && canGrade(l.prop.league));
  if (!saved) {
    return (
      <Button variant="secondary" size="mid" className={cn("w-full lg:min-h-[50px]", className)} onClick={() => onSave(amount)}>
        {word} with {dollars(amount)}
      </Button>
    );
  }
  return (
    <div className={cn("w-full rounded-lg bg-[var(--tint)] px-4 pb-3 pt-1", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <p role="status" className="flex items-center gap-2 text-[16px] font-bold text-[var(--tint-fg)]">
          <Check size={18} strokeWidth={2.75} aria-hidden /> Played with {dollars(saved.stake)}
        </p>
        <span className="-mr-2 flex">
          <button type="button" className={LINK} aria-expanded={changing} onClick={() => setChanging((c) => !c)}>
            {changing ? "Close" : "Change"}
          </button>
          <button type="button" className={LINK} onClick={() => remove(saved.id)}>
            Undo
          </button>
        </span>
      </div>
      {changing ? <Change bet={saved} pays={pays} onDone={() => setChanging(false)} /> : null}
      <p className="text-[14px] leading-5 text-[var(--fg-muted)]">
        {over ? "It's in Results." : scores ? `It scores itself after the games${tells ? ", and your phone gets the result" : ""}.` : "It's in Results. The desk can't look up every one of these, so say how it did there."}
      </p>
    </div>
  );
}

/** What really went on it, and what the app really pays. */
function Change({ bet, pays, onDone }: { bet: LedgerBet; pays: number | null; onDone: () => void }) {
  const { update } = useLedger();
  const id = useId();
  const [stake, setStake] = useState(String(bet.stake));
  const [paid, setPaid] = useState(String(bet.allHitPays ?? pays ?? ""));
  const [put, multiplier] = [Number(stake), Number(paid)];
  const ok = put > 0 && (pays == null || multiplier > 1);
  const field = (key: string, label: string, value: string, onChange: (v: string) => void, first = false) => (
    <div className="min-w-0 flex-1">
      <label htmlFor={`${id}-${key}`} className="block text-[14px] leading-5">
        {label}
      </label>
      <input id={`${id}-${key}`} className={cn(FIELD, "mt-1 w-full")} type="number" min={0} step="any" inputMode="decimal" autoFocus={first} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
  return (
    <form
      className="mb-3 mt-1 flex items-end gap-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok) return;
        update(bet.id, amend(bet, put, pays == null ? null : multiplier, pays ?? 0));
        onDone();
      }}
    >
      {field("put", "You put in $", stake, setStake, true)}
      {pays == null ? null : field("pays", "It pays ×", paid, setPaid)}
      <Button type="submit" size="mid" disabled={!ok}>
        Save
      </Button>
    </form>
  );
}
