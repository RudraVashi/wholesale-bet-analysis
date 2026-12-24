import { Check } from "lucide-react";
import type { PickCandidate } from "@/lib/pick";
import { mineWords, otherSideWords, relatedWords, sinceShown } from "@/lib/plain";
import { cn } from "@/lib/utils";

/** Where a pick stands with you: it's yours already, or it isn't what the desk said before. Nothing for most. */
export function Standing({ pick, className }: { pick: PickCandidate; className?: string }) {
  const mine = mineWords(pick);
  const said = otherSideWords(pick) ?? (sinceShown(pick) ?? relatedWords(pick))?.short;
  if (!mine && !said) return null;
  return (
    <span className={cn("flex flex-wrap items-center gap-x-2 text-[14px] leading-[19px] text-[var(--fg-muted)]", className)}>
      {mine ? (
        <span className="inline-flex items-center gap-1 font-bold text-[var(--tint-fg)]">
          <Check size={14} className="shrink-0" aria-hidden /> {mine}
        </span>
      ) : null}
      {said}
    </span>
  );
}
