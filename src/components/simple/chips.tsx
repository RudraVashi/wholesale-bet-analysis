"use client";

import { cn } from "@/lib/utils";

/** One choice out of a few, as buttons big enough for a thumb. */
export function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("flex flex-wrap gap-2", className)}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={o.id === value}
          onClick={() => onChange(o.id)}
          className={cn(
            "h-10 rounded-full px-4 text-[15px] transition-colors",
            o.id === value ? "bg-[var(--fg)] font-medium text-[var(--bg)]" : "bg-[var(--panel)] text-[var(--fg-muted)] hover:text-[var(--fg)]",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
