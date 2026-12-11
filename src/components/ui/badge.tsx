import { cn } from "@/lib/utils";

export function Badge({
  className,
  tone = "default",
  title,
  children,
}: {
  className?: string;
  tone?: "default" | "accent" | "muted" | "outline";
  title?: string;
  children: React.ReactNode;
}) {
  const tones = {
    default: "border-[var(--border)] text-[var(--fg-muted)] bg-[var(--panel-2)]",
    accent: "border-[var(--accent)]/50 text-[var(--fg)] bg-[var(--accent)]/15",
    muted: "border-transparent text-[var(--fg-dim)] bg-transparent",
    outline: "border-[var(--border)] text-[var(--fg-muted)] bg-transparent",
  };
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 rounded border px-1.5 py-px text-[10.5px] font-medium uppercase tracking-wide",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
