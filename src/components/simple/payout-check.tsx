"use client";

import { CircleAlert, CircleCheck, CircleX, type LucideIcon } from "lucide-react";
import { useId } from "react";
import { allHit, atLeast, often, overTime, payoutCall, worthAt } from "@/lib/plain";

const LOOK: Record<ReturnType<typeof payoutCall>["verdict"], { Icon: LucideIcon; color: string }> = {
  play: { Icon: CircleCheck, color: "var(--good)" },
  even: { Icon: CircleAlert, color: "var(--warn)" },
  no: { Icon: CircleX, color: "var(--neg)" },
};

export const FIELD =
  "h-11 rounded-lg bg-[var(--panel-3)] px-3 text-[16px] tabular-nums text-[var(--fg)] placeholder:text-[var(--fg-dim)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]";

/** How often picks all hit, what that's worth, and whether the payout in the app is enough. */
export function PayoutCheck({
  n,
  pAll,
  minEv,
  raw,
  onRaw,
  payout,
  placeholder,
  rough,
}: {
  n: number;
  pAll: number;
  minEv: number;
  /** The payout as typed. */
  raw: string;
  onRaw: (raw: string) => void;
  /** The same, read. Null when there's nothing to go by. */
  payout: number | null;
  placeholder: string;
  /** Why the chance is only rough, when it is. */
  rough?: string | null;
}) {
  const id = useId();
  const ev = payout != null ? pAll * payout - 1 : null;
  const call = ev != null && payout != null ? payoutCall({ ev, pAll, shown: payout, minEv }) : null;
  const look = call ? LOOK[call.verdict] : null;
  return (
    <div className="space-y-4">
      <div>
        <p className="text-[18px] font-semibold leading-snug text-[var(--fg)]">
          {allHit(n)} {often(pAll)}
        </p>
        <p className="mt-0.5 text-[15px] leading-relaxed text-[var(--fg-muted)]">
          So it&apos;s worth it only if it pays <span className="font-medium text-[var(--fg)]">{atLeast(worthAt(pAll, minEv))}</span> your money or more.
        </p>
        {rough ? <p className="mt-1.5 text-[14px] leading-relaxed text-[var(--fg-dim)]">{rough}</p> : null}
      </div>
      <div>
        <label htmlFor={id} className="text-[15px] font-medium text-[var(--fg)]">
          What does your app pay for {n === 1 ? "it" : n === 2 ? "both" : `all ${n}`} hitting?
        </label>
        <input id={id} className={`${FIELD} mt-2 block w-full`} inputMode="text" autoComplete="off" placeholder={placeholder} value={raw} onChange={(e) => onRaw(e.target.value)} />
        {raw.trim() && payout == null ? <p className="mt-1.5 text-[14px] text-[var(--fg-muted)]">Can&apos;t read that. Try 2.5x, +150 or 40¢.</p> : null}
      </div>
      {call && look ? (
        <div className="flex items-start gap-3 rounded-lg bg-[var(--panel-2)] px-4 py-3.5" role="status">
          <look.Icon size={22} className="mt-0.5 shrink-0" style={{ color: look.color }} aria-hidden />
          <div>
            <p className="text-[16px] font-semibold text-[var(--fg)]">{call.title}</p>
            <p className="mt-0.5 text-[14px] leading-relaxed text-[var(--fg-muted)]">
              {call.why} {overTime(1 + ev!)}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
