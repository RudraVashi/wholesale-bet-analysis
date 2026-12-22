import { CircleAlert, CircleCheck, CircleHelp, CircleMinus, Clock3, Eye, UserX, type LucideIcon } from "lucide-react";
import { inHundred, needInHundred, VERDICT_WORD, type Verdict } from "@/lib/plain";
import { cn } from "@/lib/utils";

/** Only picks that deserve a second look get a color: a page of skips shouldn't be a wall of red. */
const LOOK: Record<Verdict, { Icon: LucideIcon; icon: string; text: string; bg: string }> = {
  play: { Icon: CircleCheck, icon: "var(--good)", text: "var(--good-text)", bg: "color-mix(in srgb, var(--good) 16%, transparent)" },
  check: { Icon: CircleAlert, icon: "var(--warn)", text: "var(--fg)", bg: "color-mix(in srgb, var(--warn) 14%, transparent)" },
  trio: { Icon: CircleCheck, icon: "var(--accent)", text: "var(--fg)", bg: "color-mix(in srgb, var(--accent) 14%, transparent)" },
  number: { Icon: Eye, icon: "var(--warn)", text: "var(--fg)", bg: "color-mix(in srgb, var(--warn) 14%, transparent)" },
  skip: { Icon: CircleMinus, icon: "var(--fg-dim)", text: "var(--fg-muted)", bg: "var(--panel-2)" },
  sit: { Icon: UserX, icon: "var(--warn)", text: "var(--fg)", bg: "color-mix(in srgb, var(--warn) 14%, transparent)" },
  unsure: { Icon: CircleHelp, icon: "var(--fg-dim)", text: "var(--fg-muted)", bg: "var(--panel-2)" },
  started: { Icon: Clock3, icon: "var(--fg-dim)", text: "var(--fg-muted)", bg: "var(--panel-2)" },
};

/** A pick's verdict: icon and words, never color alone. */
export function VerdictChip({ verdict, word, className }: { verdict: Verdict; /** In place of the usual words. */ word?: string; className?: string }) {
  const { Icon, icon, text, bg } = LOOK[verdict];
  return (
    <span className={cn("inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[13px] font-medium", className)} style={{ background: bg, color: text }}>
      <Icon size={15} strokeWidth={2.25} style={{ color: icon }} aria-hidden />
      {word ?? VERDICT_WORD[verdict]}
    </span>
  );
}

/**
 * How often a pick hits, out of 100, against what it needs. The bar has to reach the line; the words
 * beside it say the same, so it reads without the picture. No `need` inside an entry already found
 * good enough: there the picks count together.
 */
export function ChanceMeter({ p, need, big, className }: { p: number; need?: number; big?: boolean; className?: string }) {
  const hits = inHundred(p, need);
  const bar = need == null ? null : needInHundred(need);
  return (
    <span className={cn("flex items-center gap-3", className)}>
      <span className={cn("relative min-w-0 flex-1 rounded-full bg-[var(--panel-3)]", big ? "h-2.5" : "h-1.5")} aria-hidden>
        <span className="absolute inset-y-0 left-0 rounded-full bg-[var(--accent)]" style={{ width: `${hits}%` }} />
        {bar == null ? null : (
          <span
            className={cn("absolute w-0.5 -translate-x-1/2 rounded-full bg-[var(--fg)] ring-2 ring-[var(--panel)]", big ? "-inset-y-1.5" : "-inset-y-1")}
            style={{ left: `${bar}%` }}
          />
        )}
      </span>
      <span className={cn("shrink-0 whitespace-nowrap tabular-nums text-[var(--fg-muted)]", big ? "text-[15px]" : "text-[13px]")}>
        <span className="font-medium text-[var(--fg)]">{hits} in 100</span>
        {bar == null ? null : `, needs ${bar}`}
      </span>
    </span>
  );
}
