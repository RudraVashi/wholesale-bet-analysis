import { Badge } from "@/components/ui/badge";
import { behindLabel, behindStory, type Behind } from "@/lib/behind";
import { cn } from "@/lib/utils";

/** Marks a line the books have moved past and PrizePicks hasn't; hovering tells the story. */
export function BehindBadge({
  b,
  line,
  lineAsOf,
  pricesAsOf,
  now,
  className,
}: {
  b: Behind;
  /** PrizePicks' number, when it was last seen there, and when the books' prices were read. */
  line: number;
  lineAsOf: string | null | undefined;
  pricesAsOf: string | null | undefined;
  now: number;
  className?: string;
}) {
  const s = behindStory(b, { line, lineAsOf, pricesAsOf, now });
  return (
    <Badge tone="accent" className={cn("num normal-case tracking-normal", className)} title={[s.text, s.check].filter(Boolean).join(" ")}>
      {behindLabel(b)}
    </Badge>
  );
}
