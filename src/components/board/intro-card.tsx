"use client";

import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Term } from "@/components/ui/term";
import { useStored } from "@/lib/client/store";
import { useView } from "@/lib/client/view";

/** Kept on this device only: each device gets it once. */
const INTRO_KEY = "desk.intro.analysis.v1";

/** What this side of the desk is for, and the way back to the plain one. Dismissed for good with one click. */
export function IntroCard() {
  const [dismissed, setDismissed, hydrated] = useStored<boolean>(INTRO_KEY, false);
  const { setView } = useView();
  if (!hydrated || dismissed) return null;
  return (
    <section className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl bg-[var(--accent)]/15 py-3 pl-4 pr-2" aria-label="About these pages">
      <div className="min-w-0 flex-1 basis-[280px] text-[14px] leading-relaxed">
        <p className="font-medium text-[var(--fg)]">These pages show every number behind the picks.</p>
        <p className="text-[var(--fg-muted)]">
          Tap a word with a <Term text="Every word like this has its meaning behind it. The full list is under More, in What the words mean.">dotted line</Term> to see what it
          means. For just what to play and what to skip, use Simple.
        </p>
      </div>
      <div className="ml-auto flex items-center gap-1">
        <Button size="sm" onClick={() => setView("simple")}>
          Go to Simple
        </Button>
        <Button size="sm" variant="ghost" className="px-2" aria-label="Hide this note" onClick={() => setDismissed(true)}>
          <X size={16} />
        </Button>
      </div>
    </section>
  );
}
