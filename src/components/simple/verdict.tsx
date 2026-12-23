import { CircleAlert, CircleCheck, CircleHelp, CircleMinus, Clock3, Eye, UserX, type LucideIcon } from "lucide-react";
import { inHundred, VERDICT_WORD, type Verdict } from "@/lib/plain";
import { cn } from "@/lib/utils";

const GOOD = { Icon: CircleCheck, icon: "var(--good)", word: "font-bold text-[var(--good-text)]", box: "bg-[var(--tint)] text-[var(--tint-fg)]" };
const LOOK_FIRST = { icon: "var(--warn)", word: "font-bold text-[var(--warn)]", box: "bg-[color-mix(in_srgb,var(--warn)_18%,transparent)] text-[var(--fg)]" };
const QUIET = { icon: "var(--fg-dim)", word: "text-[var(--fg-dim)]", box: "bg-[var(--panel-2)] text-[var(--fg-muted)]" };

/** Only picks that deserve a second look get a color: a page of skips shouldn't be a wall of it. */
const LOOK: Record<Verdict, { Icon: LucideIcon; icon: string; word: string; box: string }> = {
  play: GOOD,
  trio: GOOD,
  check: { ...LOOK_FIRST, Icon: CircleAlert },
  number: { ...LOOK_FIRST, Icon: Eye },
  sit: { ...LOOK_FIRST, Icon: UserX },
  skip: { ...QUIET, Icon: CircleMinus },
  unsure: { ...QUIET, Icon: CircleHelp },
  started: { ...QUIET, Icon: Clock3 },
};

/** A pick's verdict in a box of its own: icon and words, never color alone. */
export function VerdictChip({ verdict, word, className }: { verdict: Verdict; /** In place of the usual words. */ word?: string; className?: string }) {
  const { Icon, icon, box } = LOOK[verdict];
  return (
    <span className={cn("inline-flex min-h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[14px] font-bold", box, className)}>
      <Icon size={16} strokeWidth={2.25} className="shrink-0" style={{ color: icon }} aria-hidden />
      {word ?? VERDICT_WORD[verdict]}
    </span>
  );
}

/** The same without the box, under a number. */
export function VerdictWord({ verdict, word }: { verdict: Verdict; word?: string }) {
  // On two lines it's "Good in a" and "3-pick", not "Good in a 3-" and "pick".
  return <span className={cn("block text-balance text-[14px] leading-[17px]", LOOK[verdict].word)}>{(word ?? VERDICT_WORD[verdict]).replaceAll("-", "\u2011")}</span>;
}

/** "71 in 100", with the number standing out in a list. `quiet`: it isn't one to play. */
export function OutOf({ p, need, quiet }: { p: number; need?: number; quiet?: boolean }) {
  return (
    <span className="block whitespace-nowrap">
      <span className={cn("big text-[26px] leading-7", quiet && "text-[var(--fg-muted)]")}>{inHundred(p, need)}</span> <span className="text-[14px] text-[var(--fg-dim)]">in 100</span>
    </span>
  );
}
