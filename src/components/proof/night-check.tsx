import { CircleAlert, CircleCheck, Info, type LucideIcon } from "lucide-react";
import { Fold } from "@/components/ui/fold";
import { monthDay } from "@/lib/format";
import type { Level } from "@/lib/night-check";
import type { ScorebookStatus } from "@/lib/scorebook-status";
import { cn } from "@/lib/utils";

const LOOK: Record<Level, { Icon: LucideIcon; color: string; word: string }> = {
  fine: { Icon: CircleCheck, color: "var(--good-text)", word: "Fine" },
  note: { Icon: Info, color: "var(--fg-muted)", word: "Worth knowing" },
  wrong: { Icon: CircleAlert, color: "var(--neg)", word: "Wrong" },
};

/** What the desk found when it went over its last night, one line folded up unless something's wrong. Nothing before its first. */
export function NightCheck({ last, className }: Pick<ScorebookStatus, "last"> & { className?: string }) {
  if (!last) return null;
  const wrong = last.findings.filter((f) => f.level === "wrong").length;
  const aside = wrong ? `${wrong} thing${wrong === 1 ? "" : "s"} wrong` : "nothing wrong";
  return (
    <Fold label="The desk checked its last night" aside={aside} open={wrong > 0} className={cn("text-[14px]", className)}>
      <p className="text-[13px] leading-relaxed text-[var(--fg-dim)]">
        Every morning it goes over the evening before from the prices it saved, and holds what it did against what it should have done. This is {monthDay(`${last.day}T18:00:00Z`)}
        {last.done ? "" : ", with some games still to be scored"}.
      </p>
      <ul className="mt-2 space-y-2 pb-2">
        {last.findings.map(({ id, level, text }) => {
          const { Icon, color, word } = LOOK[level];
          return (
            <li key={id} className="flex items-start gap-2 leading-relaxed text-[var(--fg-muted)]">
              <Icon size={16} className="mt-[3px] shrink-0" style={{ color }} aria-label={word} />
              <span className="min-w-0">{text}</span>
            </li>
          );
        })}
      </ul>
    </Fold>
  );
}
