import { cn } from "@/lib/utils";

/** A tab or filter on the Analysis pages. `on` is the surface it sits on. */
export const chip = (active: boolean, on: "page" | "panel" = "page", className?: string) =>
  cn(
    "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[13px] transition-colors md:h-8",
    active
      ? "bg-[var(--tint)] font-semibold text-[var(--tint-fg)]"
      : cn("text-[var(--fg-muted)] hover:text-[var(--fg)]", on === "page" ? "bg-[var(--panel)] hover:bg-[var(--panel-2)]" : "bg-[var(--panel-2)] hover:bg-[var(--panel-3)]"),
    className,
  );
