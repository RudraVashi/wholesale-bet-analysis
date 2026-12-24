import { CircleMinus, CircleSlash, Clock3, Star, type LucideIcon } from "lucide-react";
import { ResultBadge, type ResultKind } from "@/components/ui/result-badge";
import type { PastPick, PastState } from "@/lib/good-picks";
import { cn } from "@/lib/utils";

/** On the pick of the day, wherever it's listed. */
export function TopMark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--fg)]", className)}>
      <Star size={14} className="fill-[var(--accent)] text-[var(--accent)]" aria-hidden /> Pick of the day
    </span>
  );
}

const OPEN: Record<Exclude<PastState, ResultKind>, { word: string; Icon: LucideIcon }> = {
  playing: { word: "Playing now", Icon: Clock3 },
  waiting: { word: "No result yet", Icon: Clock3 },
  unscored: { word: "Can't be scored", Icon: CircleSlash },
  left: { word: "Not good anymore", Icon: CircleMinus },
};

/** What became of a pick that was good: its result, or why there's none. */
export function PastBadge({ pick: { state, actual }, plain, className }: { pick: Pick<PastPick, "state" | "actual">; plain?: boolean; className?: string }) {
  if (state === "hit" || state === "miss" || state === "push" || state === "void") return <ResultBadge plain={plain} result={state} actual={actual} className={className} />;
  const { word, Icon } = OPEN[state];
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap text-[13px] text-[var(--fg-muted)]", className)}>
      <Icon size={13} strokeWidth={2.25} className="text-[var(--fg-dim)]" aria-hidden />
      {word}
    </span>
  );
}
