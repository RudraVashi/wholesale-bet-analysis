import { cn } from "@/lib/utils";

export function StatTile({
  label,
  value,
  sub,
  hero,
  className,
  onClick,
  action,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  hero?: boolean;
  className?: string;
  /** Makes the tile a button, e.g. to filter the table to what it counts. */
  onClick?: () => void;
  /** Short call to action shown under the tile when it's clickable. */
  action?: string;
}) {
  const body = (
    <>
      <div className="text-[12px] text-[var(--fg-muted)]">{label}</div>
      <div className={cn("mt-1 font-semibold text-[var(--fg)]", hero ? "text-[48px] leading-none" : "text-[22px] leading-tight")}>
        {value}
      </div>
      {sub ? <div className="mt-1.5 text-[11.5px] leading-snug text-[var(--fg-dim)]">{sub}</div> : null}
      {onClick && action ? <div className="mt-1.5 text-[11.5px] text-[var(--accent)]">{action} →</div> : null}
    </>
  );
  const base = "rounded-lg border border-[var(--border)] bg-[var(--panel)] px-4 py-3";
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(base, "text-left transition-colors hover:border-[var(--fg-dim)] hover:bg-[var(--panel-2)]", className)}>
      {body}
    </button>
  ) : (
    <div className={cn(base, className)}>{body}</div>
  );
}
