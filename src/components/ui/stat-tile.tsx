import { cn } from "@/lib/utils";

export function StatTile({
  label,
  value,
  sub,
  hero,
  className,
  onClick,
  action,
  brief,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  sub?: React.ReactNode;
  hero?: boolean;
  className?: string;
  /** What the action under the number does, e.g. filter the table to what it counts. */
  onClick?: () => void;
  action?: string;
  /** On a phone, the number alone: the label can be tapped for what it means. */
  brief?: boolean;
}) {
  return (
    <div className={cn("rounded-xl bg-[var(--panel)] px-4 py-3.5", className)}>
      <div className="text-[13px] text-[var(--fg-muted)]">{label}</div>
      <div className={cn("mt-1 font-semibold text-[var(--fg)]", hero ? "text-[32px] leading-none" : "text-[22px] leading-tight")}>
        {value}
      </div>
      {sub ? <div className={cn("mt-1.5 text-[12px] leading-snug text-[var(--fg-dim)]", brief && "hidden sm:block")}>{sub}</div> : null}
      {onClick && action ? (
        <button type="button" onClick={onClick} className="mt-1.5 text-[13px] text-[var(--accent)] hover:underline">
          {action} →
        </button>
      ) : null}
    </div>
  );
}
