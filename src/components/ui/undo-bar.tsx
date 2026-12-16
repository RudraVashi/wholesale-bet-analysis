"use client";

import { X } from "lucide-react";
import { useEffect } from "react";

export interface Undoable {
  text: string;
  undo: () => void;
}

const SHOWN_MS = 10_000;

/**
 * What was just changed, with a way back. Pinned above the phone tab bar, so it's in view wherever on
 * the page the change was made. Goes away by itself.
 */
export function UndoBar({ change, onClose }: { change: Undoable; onClose: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onClose, SHOWN_MS);
    return () => window.clearTimeout(t);
  }, [change, onClose]);
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-[calc(72px+env(safe-area-inset-bottom))] z-30 flex items-center justify-between gap-3 rounded-xl border border-[var(--accent)] bg-[var(--panel)] px-4 py-2.5 text-[14px] shadow-xl md:inset-x-auto md:bottom-5 md:right-5 md:max-w-[440px]"
    >
      <span className="min-w-0 text-[var(--fg)]">{change.text}</span>
      <span className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          className="h-9 px-2 font-medium text-[var(--accent)] hover:underline"
          onClick={() => {
            change.undo();
            onClose();
          }}
        >
          Undo
        </button>
        <button type="button" className="flex h-9 w-8 items-center justify-center text-[var(--fg-dim)] hover:text-[var(--fg)]" onClick={onClose} aria-label="Dismiss">
          <X size={14} />
        </button>
      </span>
    </div>
  );
}
