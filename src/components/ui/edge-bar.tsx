import { cn } from "@/lib/utils";

/**
 * Diverging mark for a signed value: green to the right for positive, orange to
 * the left for negative, from a gray zero line. The number stays in text ink.
 */
export function EdgeBar({
  value,
  scale,
  text,
  className,
}: {
  value: number | null;
  /** Value that fills half the bar. */
  scale: number;
  text: string;
  className?: string;
}) {
  const v = value ?? 0;
  const frac = Math.min(Math.abs(v) / scale, 1);
  return (
    <span className={cn("inline-flex items-center justify-end gap-2", className)}>
      <span className="num text-[var(--fg)]">{text}</span>
      <span className="relative inline-block h-2 w-14 shrink-0" aria-hidden>
        <span className="absolute left-1/2 top-[-2px] h-3 w-px bg-[var(--axis)]" />
        {value != null && v !== 0 ? (
          <span
            className="absolute top-0 h-2"
            style={{
              background: v > 0 ? "var(--pos)" : "var(--neg)",
              width: `${frac * 50}%`,
              left: v > 0 ? "50%" : `${50 - frac * 50}%`,
              borderRadius: v > 0 ? "0 4px 4px 0" : "4px 0 0 4px",
            }}
          />
        ) : null}
      </span>
    </span>
  );
}
