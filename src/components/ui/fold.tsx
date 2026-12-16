import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Detail that stays out of the way until it's wanted. */
export function Fold({
  label,
  aside,
  open,
  className,
  children,
}: {
  label: React.ReactNode;
  /** A few words on what's inside, next to the label. */
  aside?: React.ReactNode;
  open?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <details className={cn("group/fold", className)} open={open}>
      <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg text-[14px] text-[var(--fg-muted)] hover:text-[var(--fg)] [&::-webkit-details-marker]:hidden">
        <ChevronRight size={15} className="shrink-0 text-[var(--fg-dim)] transition-transform group-open/fold:rotate-90" aria-hidden />
        <span className="shrink-0 font-medium">{label}</span>
        {aside ? <span className="min-w-0 truncate text-[13px] text-[var(--fg-dim)]">{aside}</span> : null}
      </summary>
      <div className="pt-2">{children}</div>
    </details>
  );
}
