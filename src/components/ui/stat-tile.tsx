import { cn } from "@/lib/utils";

export function StatTile({
  label,
  value,
  sub,
  hero,
  className,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  hero?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("rounded-lg border border-[var(--border)] bg-[var(--panel)] px-4 py-3", className)}>
      <div className="text-[12px] text-[var(--fg-muted)]">{label}</div>
      <div className={cn("mt-1 font-semibold text-[var(--fg)]", hero ? "text-[48px] leading-none" : "text-[22px] leading-tight")}>
        {value}
      </div>
      {sub ? <div className="mt-1.5 text-[11.5px] leading-snug text-[var(--fg-dim)]">{sub}</div> : null}
    </div>
  );
}
