import { Check, CircleSlash, Clock3, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type ResultKind = "hit" | "miss" | "push" | "void" | "open";

const LOOK: Record<ResultKind, { word: string; color: string; Icon: typeof Check }> = {
  hit: { word: "Hit", color: "var(--good-text)", Icon: Check },
  miss: { word: "Miss", color: "var(--neg)", Icon: X },
  push: { word: "Push", color: "var(--fg-muted)", Icon: CircleSlash },
  void: { word: "Void", color: "var(--fg-muted)", Icon: CircleSlash },
  open: { word: "Waiting", color: "var(--fg-dim)", Icon: Clock3 },
};

/** The Simple view's words for them. */
const PLAIN: Record<ResultKind, string> = { hit: "Hit", miss: "Missed", push: "Tied", void: "Didn't count", open: "Waiting" };

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

/** A leg's result with the player's number: icon and word, never color alone. */
export function ResultBadge({
  result,
  actual,
  title,
  plain,
  className,
}: {
  result: ResultKind;
  actual?: number | null;
  title?: string;
  plain?: boolean;
  className?: string;
}) {
  const l = LOOK[result];
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap text-[13px] font-medium", className)} style={{ color: l.color }} title={title}>
      <l.Icon size={13} strokeWidth={2.5} aria-hidden />
      {plain ? PLAIN[result] : l.word}
      {actual != null && result !== "open" ? <span className="num font-normal text-[var(--fg-muted)]">({fmt(actual)})</span> : null}
    </span>
  );
}
