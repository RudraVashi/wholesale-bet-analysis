"use client";

import { useStored } from "@/lib/client/store";
import { DEFAULT_VIEW, VIEW_KEY, type View } from "@/lib/view";

/** The view this device shows. `hydrated` is false until the saved choice has been read. */
export function useView() {
  const [saved, setView, hydrated] = useStored<View>(VIEW_KEY, DEFAULT_VIEW);
  const view: View = saved === "analysis" ? "analysis" : "simple";
  return { view, setView, hydrated };
}
