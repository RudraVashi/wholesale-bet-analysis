"use client";

import { Hand } from "lucide-react";
import Link from "next/link";
import { useLimits } from "@/lib/client/limits";
import { startTime } from "@/lib/format";
import { limitNudge, limitWarning } from "@/lib/limits";
import { cn } from "@/lib/utils";

/** Shown on every page when a limit the user set is close, reached, or a break is on. */
export function LimitBanner() {
  const st = useLimits();
  if (!st) return null;
  const warn = limitWarning(st, startTime);
  const nudge = warn ? null : limitNudge(st);
  if (!warn && !nudge) return null;
  return (
    <div
      role="status"
      className={cn(
        "mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-4 py-2.5 text-[12.5px]",
        warn ? "border-[var(--warn)]/50 bg-[var(--warn)]/10" : "border-[var(--border)] bg-[var(--panel)]",
      )}
    >
      <Hand size={15} className="shrink-0" style={{ color: warn ? "var(--warn)" : "var(--fg-dim)" }} aria-hidden />
      <span className="text-[var(--fg)]">{warn ?? nudge}</span>
      <span className="text-[var(--fg-muted)]">
        {warn ? "Prices still show, and the desk asks before logging anything else." : "Worth deciding now when you'll stop."}{" "}
        <Link className="link" href="/settings#limits">
          Your limits
        </Link>
      </span>
    </div>
  );
}
