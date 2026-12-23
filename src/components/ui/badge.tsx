import { Children, isValidElement } from "react";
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
    default: "border-transparent text-[var(--fg)] bg-[var(--panel-3)]",
    accent: "border-transparent text-[var(--tint-fg)] bg-[var(--tint)]",
    muted: "border-transparent px-0 text-[var(--fg-dim)] bg-transparent",
    outline: "border-[var(--border)] text-[var(--fg-muted)] bg-transparent",
  };
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-px text-[12px] font-medium leading-[18px]",
        tones[tone],
        className,
      )}
    >
      {Children.toArray(children).some((c) => isValidElement(c)) ? children : <span className="inline-block first-letter:uppercase">{children}</span>}
    </span>
  );
}
