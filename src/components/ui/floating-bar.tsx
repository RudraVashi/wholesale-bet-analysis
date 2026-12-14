"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * A summary pinned above the phone tab bar for a panel that sits below a long
 * list (the combo checker, your goblin picks). Tapping it scrolls to the
 * panel; it hides while the panel is on screen, and on wide screens where the
 * panel sits beside the list.
 */
export function FloatingBar({ targetId, children, action = "Review" }: { targetId: string; children: React.ReactNode; action?: string }) {
  const [targetVisible, setTargetVisible] = useState(false);
  useEffect(() => {
    const el = document.getElementById(targetId);
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setTargetVisible(Boolean(e?.isIntersecting)), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, [targetId]);
  if (targetVisible) return null;
  return (
    <button
      type="button"
      onClick={() => document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "start" })}
      className="fixed inset-x-3 bottom-[calc(72px+env(safe-area-inset-bottom))] z-30 flex items-center justify-between gap-3 rounded-lg border border-[var(--accent)] bg-[var(--panel)] px-4 py-3 text-left shadow-xl md:inset-x-auto md:bottom-5 md:right-5 md:w-[360px] xl:hidden"
    >
      <span className="min-w-0 text-[13px] text-[var(--fg)]">{children}</span>
      <span className="flex shrink-0 items-center gap-1 text-[12.5px] text-[var(--accent)]">
        {action} <ChevronDown size={14} aria-hidden />
      </span>
    </button>
  );
}
