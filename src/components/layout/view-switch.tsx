"use client";

import { useView } from "@/lib/client/view";
import type { View } from "@/lib/view";
import { cn } from "@/lib/utils";

const VIEWS: { id: View; label: string; title: string }[] = [
  { id: "simple", label: "Simple", title: "Plain words: what's worth playing and what to skip" },
  { id: "analysis", label: "Analysis", title: "Every price, chance and edge behind it" },
];

/** Simple or Analysis, on every page. The lit half is styled off <html data-view>, so it's right before React loads. */
export function ViewSwitch({ className, onChange }: { className?: string; onChange?: () => void }) {
  const { view, setView } = useView();
  return (
    <div role="group" aria-label="View" className={cn("flex shrink-0 gap-1 rounded-lg bg-[var(--panel-2)] p-1", className)}>
      {VIEWS.map((v) => (
        <button
          key={v.id}
          type="button"
          data-view-tab={v.id}
          aria-pressed={view === v.id}
          title={v.title}
          onClick={() => {
            setView(v.id);
            onChange?.();
          }}
          className="h-9 flex-1 rounded-[9px] px-3.5 text-[14px] font-semibold text-[var(--fg-muted)] transition-colors hover:text-[var(--fg)]"
        >
          {v.label}
        </button>
      ))}
    </div>
  );
}
