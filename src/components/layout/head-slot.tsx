"use client";

import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

export const HEAD_SLOT = "head-slot";

const WIDE = "(min-width: 1024px)";
const watch = (onChange: () => void) => {
  const m = window.matchMedia(WIDE);
  m.addEventListener("change", onChange);
  return () => m.removeEventListener("change", onChange);
};

/** Whether there's room for two columns and a full header. */
export const useWide = () =>
  useSyncExternalStore(
    watch,
    () => window.matchMedia(WIDE).matches,
    () => false,
  );

/** A page's own switch: in the header on a wide screen, and on a phone, which has no header, where the page puts it. */
export function HeadSlot({ children }: { children: React.ReactNode }) {
  const wide = useWide();
  const slot = wide ? document.getElementById(HEAD_SLOT) : null;
  return slot ? createPortal(children, slot) : children;
}
