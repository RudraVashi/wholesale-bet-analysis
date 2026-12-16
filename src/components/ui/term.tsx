"use client";

import { useId, useRef } from "react";
import { glossary, type TermId } from "@/lib/glossary";
import { cn } from "@/lib/utils";

type Props = { children: React.ReactNode; className?: string } & (
  | { /** A word from the glossary. */ id: TermId; title?: never; text?: never }
  | { id?: never; title?: string; /** A meaning that belongs to this one spot. */ text: string }
);

/** A word that says what it means when you tap it. Works with a finger, a mouse and a keyboard. */
export function Term({ id, title, text, children, className }: Props) {
  const popId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  const entry = id ? glossary(id) : null;

  /** Under the word, or over it when there's no room, and always on screen. */
  function place() {
    const b = button.current?.getBoundingClientRect();
    const el = box.current;
    if (!b || !el) return;
    const width = Math.min(320, window.innerWidth - 24);
    el.style.width = `${width}px`;
    el.style.left = `${Math.max(12, Math.min(b.left, window.innerWidth - width - 12))}px`;
    const height = el.offsetHeight;
    const over = b.bottom + 8 + height > window.innerHeight - 12 && b.top - 8 - height > 12;
    el.style.top = `${over ? b.top - 8 - height : b.bottom + 8}px`;
  }

  return (
    <>
      <button ref={button} type="button" popoverTarget={popId} className={cn("term", className)}>
        {children}
      </button>
      <span
        ref={box}
        id={popId}
        popover="auto"
        className="term-box"
        onBeforeToggle={(e) => {
          if (e.newState === "open") place();
        }}
        onToggle={(e) => {
          if (e.newState !== "open") return;
          place();
          // It's pinned to the screen, so it goes when the page moves under it.
          window.addEventListener("scroll", () => box.current?.hidePopover(), { once: true, passive: true, capture: true });
        }}
      >
        {entry || title ? <span className="mb-1 block font-semibold text-[var(--fg)]">{entry?.term ?? title}</span> : null}
        <span className="block">{entry?.def ?? text}</span>
      </span>
    </>
  );
}
