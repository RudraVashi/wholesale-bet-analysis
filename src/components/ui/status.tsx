import { AlertTriangle, CheckCircle2, CircleHelp, Clock3, XCircle } from "lucide-react";
import type { Freshness } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Status always carries an icon and a word; color is never the only signal. */

const STATUS = {
  fresh: { color: "var(--good)", Icon: CheckCircle2, word: "Fresh" },
  aging: { color: "var(--warn)", Icon: Clock3, word: "Aging" },
  stale: { color: "var(--critical)", Icon: XCircle, word: "Stale" },
  unknown: { color: "var(--fg-dim)", Icon: CircleHelp, word: "Unknown" },
  warn: { color: "var(--warn)", Icon: AlertTriangle, word: "Check" },
} as const;

export function StatusPill({
  state,
  label,
  title,
  className,
}: {
  state: Freshness | "warn";
  label?: string;
  title?: string;
  className?: string;
}) {
  const s = STATUS[state];
  return (
    <span title={title} className={cn("inline-flex items-center gap-1 text-[11.5px] text-[var(--fg-muted)]", className)}>
      <s.Icon size={13} strokeWidth={2.25} style={{ color: s.color }} aria-hidden />
      <span>{label ?? s.word}</span>
    </span>
  );
}
